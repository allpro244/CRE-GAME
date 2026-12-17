// EVERY PORTED STEP IN RUST, IN THE MONTH ITSELF (RUST_PORT_PLAN.md phase 3).
//
// test/rs-step.mjs proves each step on the states a month ENDS on (and jittered
// copies). A step inside the month meets another state: the one the steps
// before it in the same month left. This runs real months in TypeScript with
// sim.ts's monthStepHook on: at every step that has a Rust port (viaRs in
// sim.ts), the state as the step meets it is copied, the TypeScript step runs
// on the game as usual, the Rust step runs on the copy, and the two states (and
// what the step returns) must be identical. The game follows TypeScript
// throughout, so the first difference is reported at the step and month where
// it arises, not as a drift some steps later.
//
//   node tools/engine-rs.mjs --typed-state <dir>
//   node test/rs-shadow.mjs --typed <dir> [--months 3] [--seeds 550991,12007] [--skip a,b] [--only a,b] [--max 3] [--levered] [--order]
//
// --levered: the player opens with a few levered deeds (test/rs-player.mjs), so the holdings loop's steps run
// (tickLoan, once a deed); a new game's player owns none.
//
// --max n: stop after n differing steps (default 3); each is listed with its first differences.
//
// --baseline: pnpm baseline's game (its generated town, a new game's opening cash). --at N: shadow from month N.
//
// --bot AT: pnpm conserve's game instead (its opening, its bot buying, borrowing and selling), played in TypeScript
// alone for AT months, then shadowed for --months more with the bot still playing. A new game's opening never
// reaches what years of a player's deals do (TS_RETIRE_PLAN.md: seed 22 split in month 37).
import { assertFreshBundle } from "./fresh.mjs";
import { createRequire } from "node:module";
import { leverPlayer } from "./rs-player.mjs";

assertFreshBundle();
const E = await import("./.engine.mjs");
const { loadCity, appWhere } = await import("./city.mjs");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TYPED = arg("--typed");
if (!TYPED) { console.error("rs-shadow: --typed <dir> (node tools/engine-rs.mjs --typed-state <dir>)"); process.exit(2); }
const rs = createRequire(import.meta.url)(`${TYPED}/engine_rs.js`);
const MONTHS = Number(arg("--months", 3));
const SEEDS = arg("--seeds", "550991,12007").split(",").map(Number);
const SKIP = new Set(arg("--skip", "").split(",").filter(Boolean));
/** --only a,b: shadow these steps alone */
const ONLY = arg("--only") ? new Set(arg("--only").split(",")) : null;
// --order: also where Rust holds a map of numbers sorted and TypeScript does not (a map built through serde_json's Map,
// which sorts): a later read that walks it (a tie-break, a sum) then walks it in another order
const ORDER = process.argv.includes("--order");
function order(a, b, path, out, max = 6) {
  if (out.length >= max || !a || !b || typeof a !== "object" || typeof b !== "object" || a.__ta) return;
  if (Array.isArray(a)) { if (Array.isArray(b)) for (let i = 0; i < Math.min(a.length, b.length); i++) order(a[i], b[i], `${path}[${i}]`, out, max); return; }
  const ka = Object.keys(a).filter((k) => k in b), kb = Object.keys(b).filter((k) => k in a);
  // only a map of numbers (a mix, a table of shares): what a read walks for a sum or a tie-break. A record read by
  // name (a firm's horizon, a negotiation's party) is a JSON value in Rust, which serde writes sorted, and means nothing
  const numeric = kb.every((k) => typeof b[k] === "number");
  const sorted = numeric && kb.length > 1 && kb.every((k, i) => !i || kb[i - 1] < k);
  if (sorted && ka.join() !== kb.join()) out.push(`${path}: keys in order ${ka.slice(0, 6).join(",")} (TypeScript) vs sorted ${kb.slice(0, 6).join(",")} (Rust)`);
  for (const k of ka) order(a[k], b[k], `${path}.${k}`, out, max);
}
const MAX = Number(arg("--max", 3));

function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
const replacer = (_k, v) => ArrayBuffer.isView(v) && !(v instanceof DataView)
  ? { __ta: v.constructor.name, b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v;
const reviveTa = (v) => {
  const bin = atob(v.b64); const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new globalThis[v.__ta](u8.buffer);
};
const noNegZero = (_k, v) => (Object.is(v, -0) ? 0 : v);
/** Every difference between two values, keys compared as sets (rs-step.mjs `diff`). */
function diff(a, b, path, out, max = 12) {
  if (out.length >= max) return;
  if (a?.__ta && b?.__ta && a.b64 !== b.b64 && a.__ta === b.__ta) {
    const x = reviveTa(a), y = reviveTa(b);
    if (x.length !== y.length) { out.push(`${path}: length ${x.length} vs ${y.length}`); return; }
    for (let i = 0; i < x.length && out.length < max; i++) if (!Object.is(x[i], y[i])) out.push(`${path}[${i}]: ${x[i]} (TypeScript) vs ${y[i]} (Rust)`);
    return;
  }
  if (typeof a === "number" && typeof b === "number") { if (!Object.is(a, b)) out.push(`${path}: ${a} (TypeScript) vs ${b} (Rust)`); return; }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") { if (a !== b) out.push(`${path}: ${JSON.stringify(a)?.slice(0, 60)} vs ${JSON.stringify(b)?.slice(0, 60)}`); return; }
  if (Array.isArray(a) !== Array.isArray(b)) { out.push(`${path}: array vs object`); return; }
  if (Array.isArray(a)) {
    if (a.length !== b.length) { out.push(`${path}: length ${a.length} vs ${b.length}`); return; }
    for (let i = 0; i < a.length; i++) diff(a[i], b[i], `${path}[${i}]`, out, max);
    return;
  }
  for (const k of Object.keys(a)) { if (!(k in b)) out.push(`${path}.${k}: only in TypeScript`); else diff(a[k], b[k], `${path}.${k}`, out, max); }
  for (const k of Object.keys(b)) if (!(k in a)) out.push(`${path}.${k}: only in Rust`);
}

// --baseline: pnpm baseline's game (tools/baseline.mjs): the generated town "somewhere", the opening cash as a new game's
const BASELINE = process.argv.includes("--baseline");
const city = BASELINE ? await (async () => {
  const { makeCity } = await import("../src/citygen/index.mjs");
  const b = makeCity("somewhere", 1, {}); E.normalizeParcels(b.parcels);
  return { size: b.size, parcels: b.parcels, adjacency: b.adjacency, bbls: Object.keys(b.parcels) };
})() : loadCity(0, E.normalizeParcels);
const { adjacency } = city;
const PARCELS_TEXT = JSON.stringify(city.parcels);
// a split writes the parcel table (outside the state): each seed plays on its own copy of it and of the BBL list,
// the TypeScript step writing this copy and the Rust step Rust's own (loaded again for each seed)
let parcels = JSON.parse(PARCELS_TEXT), bbls = [...city.bbls];

/**
 * --split: a firm files a two-lot split of one of its deeds at the opening, recorded in month 2 (lotsplit.ts
 * tickSplits), so the months carry a parcel table that changes (RUST_PORT_PLAN.md: the table is outside the state).
 */
function fileSplit(g, table) {
  if (!process.argv.includes("--split")) return g;
  for (const r of g.rivals ?? []) {
    const b = r.bbls.find((q) => table[q] && table[q].lotArea > 4000 && !g.listings.some((l) => l.bbl === q) && !g.developments?.[q] && !g.cityLoans?.[q]);
    if (!b) continue;
    const P = table[b], a = Math.round(P.lotArea / 2);
    const piece = (bbl, area, i) => ({ bbl, a: area, f: (P.lotFront ?? 25) / 2, d: P.lotDepth ?? 100, c: [P.centroid[0] + i * 1e-4, P.centroid[1]] });
    g.splits = [...(g.splits ?? []), { id: 1, parent: b, cuts: [], n: 2, pieces: [piece(b, a, 0), piece(`${b}-s1`, P.lotArea - a, 1)], kind: "minor", filedM: g.month, doneM: g.month + 2, cost: 3e4, odds: 1, by: r.id }];
    return g;
  }
  return g;
}
const ADJ_TEXT = JSON.stringify(adjacency ?? null); // the lot adjacency a firm's scheme assembles on (state::ADJACENCY)
const load = () => {
  const n = rs.parcels_load(PARCELS_TEXT); if (String(n).startsWith("error")) { console.error(`rs-shadow: parcels_load: ${n}`); process.exit(1); }
  const a = rs.adjacency_load(ADJ_TEXT); if (String(a).startsWith("error")) { console.error(`rs-shadow: adjacency_load: ${a}`); process.exit(1); }
};
load();

/**
 * Branches the Rust port does not have yet, by step: the month runs them in TypeScript alone and they are
 * listed at the end of every run, so a gap is never silent. Remove an entry when its branch lands.
 */
const GAPS = {
};
const gapped = {};
/** Steps whose Rust arm returns something the month does not ask for (the pieces a driver puts in its own table). */
const RET_HARNESS = new Set(["tickSplits", "restoreCuts"]);
const seen = {}, bad = {}, spent = { ts: 0, rs: 0, copy: 0 };
let fails = 0, month = 0, seed = 0;
E.monthStepHook.on = (name, s, run, args) => {
  if (SKIP.has(name) || (ONLY && !ONLY.has(name)) || fails >= MAX) return run();
  if (GAPS[name]?.(s)) { gapped[name] = (gapped[name] ?? 0) + 1; return run(); }
  let t = performance.now();
  const text = JSON.stringify(s, replacer);
  // what a step is handed besides the state (sim.ts viaRs), read as it meets the state, before TypeScript runs it
  const argText = args ? JSON.stringify(args(), replacer) : null;
  spent.copy += performance.now() - t;
  t = performance.now();
  const ret = run();
  spent.ts += performance.now() - t;
  const want = JSON.parse(JSON.stringify(s, replacer));
  t = performance.now();
  const [got, gotRet] = rs.state_step(argText === null ? name : `${name}\u0002${argText}`, text).split("\u0001");
  spent.rs += performance.now() - t;
  seen[name] = (seen[name] ?? 0) + 1;
  const out = [];
  if (got.startsWith("error: ")) out.push(got.slice(0, 300));
  else {
    diff(want, JSON.parse(got), "$", out);
    if (ORDER) order(want, JSON.parse(got), "$", out);
    // a step whose Rust arm returns what rs-step.mjs asks of it, where the month asks nothing (tickSplits)
    if (!(ret === undefined && RET_HARNESS.has(name)) && (ret !== undefined || gotRet !== undefined)) diff(ret === undefined ? null : JSON.parse(JSON.stringify(ret, replacer)), gotRet === undefined ? null : JSON.parse(gotRet, noNegZero), "return", out);
  }
  if (out.length) {
    fails++; bad[name] = (bad[name] ?? 0) + 1;
    console.error(`FAIL  seed ${seed} month ${month} ${name}:\n        ${out.join("\n        ")}`);
    if (process.env.RS_FAILDUMP) {
      const fs = createRequire(import.meta.url)("node:fs");
      fs.mkdirSync(process.env.RS_FAILDUMP, { recursive: true });
      fs.writeFileSync(`${process.env.RS_FAILDUMP}/shadow-${name}-${seed}-${month}.json`, text);
    }
  }
  return ret;
};

for (seed of SEEDS) {
  E.monthStepHook.on && load();
  parcels = JSON.parse(PARCELS_TEXT); bbls = [...city.bbls];
  const BOT_AT = arg("--bot") ? Number(arg("--bot")) : null;
  let g = BOT_AT !== null ? E.firstListings(E.newGame(seed, parcels, undefined, undefined), parcels, bbls)
    : fileSplit(E.firstListings(E.newGame(seed, parcels, BASELINE ? undefined : 40_000_000, undefined, appWhere(city)), parcels, bbls), parcels);
  let bot = null;
  if (BOT_AT !== null) {
    const { makeConserveBot } = await import("./conserve-bot.mjs");
    bot = makeConserveBot(E, { seed, START: g.cash });
    const hook = E.monthStepHook.on; E.monthStepHook.on = null;
    for (let m = 0; m < BOT_AT; m++) { g = E.advanceQuarter(g, parcels, bbls, adjacency); g = bot.step(g, parcels, m); }
    E.monthStepHook.on = hook;
    rs.parcels_load(JSON.stringify(parcels));   // the table as the bot's years left it
    if (process.env.RS_FAILDUMP) { const fs = createRequire(import.meta.url)("node:fs"); fs.mkdirSync(process.env.RS_FAILDUMP, { recursive: true }); fs.writeFileSync(`${process.env.RS_FAILDUMP}/parcels.json`, JSON.stringify(parcels)); fs.writeFileSync(`${process.env.RS_FAILDUMP}/adjacency.json`, ADJ_TEXT); }
  }
  // --levered: the player with loans (test/rs-player.mjs), so the holdings loop's steps meet a book
  if (process.argv.includes("--levered")) g = leverPlayer(E, g, parcels);
  // --at N (not with --bot): the months before N in TypeScript alone, then shadowed from there
  if (BOT_AT === null && arg("--at")) {
    const hook = E.monthStepHook.on; E.monthStepHook.on = null;
    for (let m = 0; m < Number(arg("--at")); m++) g = E.advanceQuarter(g, parcels, bbls, adjacency);
    E.monthStepHook.on = hook;
    rs.parcels_load(JSON.stringify(parcels));
  }
  for (let m = 1; m <= MONTHS && fails < MAX; m++) {
    month = g.month + 1;
    if (bot) { g = E.advanceQuarter(g, parcels, bbls, adjacency); g = bot.step(g, parcels, BOT_AT + m - 1); }
    else g = E.advanceMonth(g, parcels, bbls, adjacency);
  }
  if (process.argv.includes("--split")) for (const sp of g.splits ?? []) console.log(`      --split: ${sp.parent} ${sp.done ? "recorded" : sp.lapsed ? `lapsed (${sp.lapsed})` : "pending"}, ${sp.pieces.filter((q) => parcels[q.bbl]).length} of ${sp.pieces.length} pieces in the table`);
  console.log(`      seed ${seed}: ${MONTHS} month(s)`);
}
const names = Object.keys(seen);
console.log(`      ${names.length} steps shadowed: ${names.map((n) => `${n} ${seen[n]}${bad[n] ? ` (${bad[n]} differ)` : ""}`).join(", ")}`);
if (Object.keys(gapped).length) console.log(`      not yet in Rust, run in TypeScript alone: ${Object.entries(gapped).map(([k, n]) => `${k} ${n}`).join(", ")}`);
console.log(`      time: TypeScript steps ${(spent.ts / 1000).toFixed(1)} s, Rust steps ${(spent.rs / 1000).toFixed(1)} s (each reading the state's JSON), copies ${(spent.copy / 1000).toFixed(1)} s`);
if (fails) { console.error(`rs-shadow: ${fails} step(s) differ in the month`); process.exit(1); }
console.log(`rs-shadow: every ported step in the month leaves the state as TypeScript does`);
