// THE MONTH DRIVEN BY RUST WHERE IT CAN BE (RUST_PORT_PLAN.md, the switch-on's dry run).
//
// test/rs-shadow.mjs runs each ported step in Rust on a copy and keeps the
// TypeScript result. This keeps RUST'S: at every step wrapped in viaRs (sim.ts)
// the state goes to Rust as JSON and the game continues on what comes back,
// replaced in place (the same GameState object, its contents swapped). The
// same game is also run in TypeScript alone, and after every month the two
// must be identical. A difference here that rs-shadow does not show is the
// month holding on to an object from before a step (a local alias, a cache
// keyed on an object), which the switch-on has to cut.
//
//   node tools/engine-rs.mjs --typed-state <dir>
//   node test/rs-drive.mjs --typed <dir> [--months 3] [--seeds 550991] [--skip a,b] [--only a,b] [--levered] [--held] [--why]
//
// --levered: the player opens with a few levered deeds (test/rs-player.mjs), so the holdings loop's steps run.
import { assertFreshBundle } from "./fresh.mjs";
import { createRequire } from "node:module";
import { leverPlayer } from "./rs-player.mjs";

assertFreshBundle();
const E = await import("./.engine.mjs");
const { loadCity, appWhere } = await import("./city.mjs");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TYPED = arg("--typed");
if (!TYPED) { console.error("rs-drive: --typed <dir> (node tools/engine-rs.mjs --typed-state <dir>)"); process.exit(2); }
const rs = createRequire(import.meta.url)(`${TYPED}/engine_rs.js`);
const MONTHS = Number(arg("--months", 3));
const SEEDS = arg("--seeds", "550991").split(",").map(Number);
const SKIP = new Set(arg("--skip", "").split(",").filter(Boolean));
/** --only a,b: drive these steps alone (to find which one a difference comes from) */
const ONLY = arg("--only") ? new Set(arg("--only").split(",")) : null;

function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
const replacer = (_k, v) => ArrayBuffer.isView(v) && !(v instanceof DataView)
  ? { __ta: v.constructor.name, b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v;
const reviver = (_k, v) => {
  if (v && typeof v === "object" && typeof v.__ta === "string" && typeof v.b64 === "string") {
    const bin = atob(v.b64); const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new globalThis[v.__ta](u8.buffer);
  }
  return v;
};
/** The first differences between two JSON values. */
function diff(a, b, path, out, max = 12) {
  if (out.length >= max) return;
  if (typeof a === "number" && typeof b === "number") { if (!Object.is(a, b)) out.push(`${path}: ${a} (TypeScript) vs ${b} (Rust-driven)`); return; }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") { if (a !== b) out.push(`${path}: ${JSON.stringify(a)?.slice(0, 60)} vs ${JSON.stringify(b)?.slice(0, 60)}`); return; }
  if (a.__ta && b.__ta) { if (a.b64 !== b.b64) out.push(`${path}: typed column differs`); return; }
  if (Array.isArray(a)) {
    if (a.length !== b.length) { out.push(`${path}: length ${a.length} vs ${b.length}`); return; }
    for (let i = 0; i < a.length; i++) diff(a[i], b[i], `${path}[${i}]`, out, max);
    return;
  }
  for (const k of Object.keys(a)) { if (!(k in b)) out.push(`${path}.${k}: only in TypeScript`); else diff(a[k], b[k], `${path}.${k}`, out, max); }
  for (const k of Object.keys(b)) if (!(k in a)) out.push(`${path}.${k}: only in Rust-driven`);
}

/**
 * WRITE A STEP'S RESULT INTO THE STATE IN PLACE: every object and array that is still there keeps its identity,
 * and only values that changed are written. The month keeps views and memos keyed on the objects they were built
 * from (rivals.ts bookIndex on each firm, the month's positions), and which moment of the month a view is first
 * built at is part of what the month does (tenantMarket.ts locCtx). Replacing the whole state with fresh objects
 * mid-month rebuilt those views on a later state: a firm's walk-away price on a talk moved (seed 550991, month 8),
 * a firm's looks were filed as passes (12007, month 6). A typed column of the same kind and length is copied into.
 */
/**
 * THE ECON'S WHOLE-REPLACED FIELDS ARE REPLACED WHOLE. TypeScript's writers hand these a fresh object (the bands
 * and their clock, bands.ts; last year's queue; the comps, comps.ts; the desks' prices, lenders.ts; the tenders,
 * contractors.ts; the cap grid and location risk), and the land memo tells a move by the object's identity
 * (value.ts residualGateHolds; landMarketRead compares a field with itself when it was written into in place).
 * Patched into the old object, the land memo kept its prices across a January re-stamp driven by Rust (seed 12007,
 * month 12: land-talk walk-aways $1,000 apart, stampBands). A field whose data did not move keeps its object.
 */
const WHOLE = new Set((process.env.RS_WHOLE ?? "tierCtx,bandStamp,landQueuePrev,landComps,deskPx,tenderExp,capFit,locRisk").split(",").filter(Boolean));
const sameJson = (a, b) => JSON.stringify(a, replacer) === JSON.stringify(b, replacer);
function patchInto(dst, src, path = "") {
  if (path === "econ") {
    for (const k of Object.keys(dst)) if (!(k in src)) delete dst[k];
    for (const k of Object.keys(src)) dst[k] = WHOLE.has(k) && dst[k] && typeof dst[k] === "object" ? (sameJson(dst[k], src[k]) ? dst[k] : revived(src[k])) : patchValue(dst[k], src[k]);
    return dst;
  }
  if (Array.isArray(dst) && Array.isArray(src)) {
    for (let i = 0; i < src.length; i++) dst[i] = patchValue(dst[i], src[i]);
    dst.length = src.length;
    return dst;
  }
  for (const k of Object.keys(dst)) if (!(k in src)) delete dst[k];
  for (const k of Object.keys(src)) dst[k] = path === "" && k === "econ" ? patchEcon(dst[k], src[k]) : patchValue(dst[k], src[k]);
  return dst;
}
function patchEcon(a, b) { return a && b && typeof a === "object" && typeof b === "object" ? patchInto(a, b, "econ") : b; }
function patchValue(a, b) {
  // a typed column as the replacer wrote it, revived here rather than by JSON.parse's reviver (which makes the
  // parse of a 5 MB state ~5x slower: a crossing's largest single cost)
  if (b && typeof b === "object" && typeof b.__ta === "string" && typeof b.b64 === "string") b = reviver("", b);
  if (ArrayBuffer.isView(a) && ArrayBuffer.isView(b)) {
    if (a.constructor === b.constructor && a.length === b.length) { a.set(b); return a; }
    return b;
  }
  if (a && b && typeof a === "object" && typeof b === "object" && !ArrayBuffer.isView(a) && !ArrayBuffer.isView(b)
    && Array.isArray(a) === Array.isArray(b)) return patchInto(a, b, "-");
  return revived(b);
}
/** A new value from a crossing, its typed columns revived (patchValue's job where nothing was there to patch). */
function revived(v) {
  if (!v || typeof v !== "object" || ArrayBuffer.isView(v)) return v;
  if (typeof v.__ta === "string" && typeof v.b64 === "string") return reviver("", v);
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = revived(v[i]); return v; }
  for (const k of Object.keys(v)) v[k] = revived(v[k]);
  return v;
}
const PATCH = !process.argv.includes("--replace");

const city = loadCity(0, E.normalizeParcels);
const { adjacency } = city;
const PARCELS_TEXT = JSON.stringify(city.parcels);
// A SPLIT WRITES THE PARCEL TABLE, which is outside the state (lotsplit.ts tickSplits). Each run plays on its own copy
// of the table and the BBL list, and a split recorded by Rust is put into this run's copy from the state
// (sim.ts restoreCuts, the game's own load path): Rust's table took the same pieces in its own step.
let parcels = JSON.parse(PARCELS_TEXT), bbls = [...city.bbls];
const freshTable = () => { parcels = JSON.parse(PARCELS_TEXT); bbls = [...city.bbls]; };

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
const GAPS = {};
/**
 * WHAT A STEP LEAVES OUTSIDE THE STATE, put back from what its Rust arm returns. tickStreetRolls books each firm's
 * leasing commissions into rivalLedger.ts's month-long OPEX (module memory, taken by the firm's money block later
 * in the month); the Rust arm returns what it booked, firm by firm, and it is booked here the same way.
 */
const SIDE = {
  tickSplits: (s) => { E.restoreCuts(s, parcels, bbls); },
  // jobDelivered's takeout (originateRow) and the starts add rows to s.cityLoans in place: TS's loan index must be told (LOAN_REV)
  tickCityGrowth: () => { E.loanBookTouched(); },
  // credit.ts's memo of the line's room is module memory too: these steps are handed it and return the one they leave
  holdingsMonth: (s, ret) => { E.setLocMemo(s, ret); return ret; },
  debtClaims: (s, ret) => { E.setLocMemo(s, ret); return ret; },
  tickStreetRolls: (s, ret) => ret.forEach((o, i) => { const r = s.rivals[i]; if (r) { E.noteRivalOpex(r, "capex", o.capex); E.noteRivalOpex(r, "leasing", o.leasing); } }),
};
const driven = {};
// --held: the state stays in Rust across consecutive steps and comes back only where TypeScript runs (sim.ts viaTs
// and monthMark: RUST_PORT_PLAN.md phase 2's held state), as the switch-on will hold it
const HELD = process.argv.includes("--held");
let held = false, heldOk = false, tsDepth = 0, crossings = 0;
/** --why: where the state crossed, and how often (what the port has left to hold) */
const WHY = {};
const why = (k) => { WHY[k] = (WHY[k] ?? 0) + 1; };
/** The held state back into the game's own object (as a crossing patches it), and no longer held. */
const release = (s) => {
  if (!held) return;
  held = false; crossings++;
  const got = rs.state_release();
  if (got.startsWith("error: ")) throw new Error(`release: ${got.slice(0, 300)}`);
  if (PATCH) patchInto(s, JSON.parse(got)); else { const next = JSON.parse(got, reviver); for (const k of Object.keys(s)) delete s[k]; Object.assign(s, next); }
  E.migrateNegs(s);
};
const markTs = (name, s, run) => { if (held) why(`given back for ${name}`); release(s); tsDepth++; try { return run(); } finally { tsDepth--; } };
const mark = (s, at) => { if (at === "ts" && held) why("given back at a mark"); if (at === "ts") release(s); heldOk = at === "rs"; };
const drive = (name, s, run, args) => {
  if (SKIP.has(name) || (ONLY && !ONLY.has(name)) || GAPS[name]?.(s)) { release(s); return run(); }
  // --roundtrip: no Rust, the state only read back from its own JSON (what any crossing does to it)
  if (process.argv.includes("--roundtrip")) {
    const r = run();
    // --keepinf: the round trip carries Infinity and -0 (to tell what plain JSON loses)
    const keep = process.argv.includes("--keepinf");
    const rep = keep ? (k, v) => (v === Infinity ? "__+inf" : v === -Infinity ? "__-inf" : Object.is(v, -0) ? "__-0" : replacer(k, v)) : replacer;
    const rev = keep ? (k, v) => (v === "__+inf" ? Infinity : v === "__-inf" ? -Infinity : v === "__-0" ? -0 : reviver(k, v)) : reviver;
    const next = JSON.parse(JSON.stringify(s, rep), rev);
    if (PATCH) patchInto(s, next); else { for (const k of Object.keys(s)) delete s[k]; Object.assign(s, next); }
    if (process.argv.includes("--migrate")) E.migrateNegs(s);
    driven[name] = (driven[name] ?? 0) + 1;
    return r;
  }
  // a step with arguments reads them off the game's object, so the held state comes back first
  if (args && held) { why(`given back for ${name}'s arguments`); release(s); }
  if (HELD && heldOk && tsDepth === 0 && !args) {
    if (!held) { const e = rs.state_hold(JSON.stringify(s, replacer)); if (e) throw new Error(`hold: ${e}`); held = true; crossings++; }
    const out = rs.state_step_held(name);
    if (out.startsWith("error: ")) throw new Error(`${name}: ${out.slice(0, 300)}`);
    driven[name] = (driven[name] ?? 0) + 1;
    const back = out ? JSON.parse(out.slice(1), reviver) : undefined;
    // a step that leaves something outside the state reads the state it left: give it back first
    if (SIDE[name]) { why(`given back for ${name}'s side effect`); release(s); SIDE[name](s, back); return undefined; }
    return back;
  }
  crossings += 2; why(name + (tsDepth ? " (inside TypeScript)" : heldOk ? "" : " (outside the month)"));
  const [got, ret] = rs.state_step(args ? `${name}\u0002${JSON.stringify(args(), replacer)}` : name, JSON.stringify(s, replacer)).split("\u0001");
  if (got.startsWith("error: ")) throw new Error(`${name}: ${got.slice(0, 300)}`);
  if (PATCH) patchInto(s, JSON.parse(got)); else { const next = JSON.parse(got, reviver); for (const k of Object.keys(s)) delete s[k]; Object.assign(s, next); }
  // THE CROSSING IS A SAVE AND A LOAD: JSON writes Infinity as null, and an approached owner's open-ended clock
  // (negs[].T = Infinity) came back as null, so the talk expired the next month (seed 12007, month 3; 550991,
  // month 8). The game's own load fix-up (acquire.ts migrateNegs, run by saves.ts on every load) makes it whole.
  E.migrateNegs(s);
  driven[name] = (driven[name] ?? 0) + 1;
  const back = ret === undefined ? undefined : JSON.parse(ret, reviver);
  if (SIDE[name]) return SIDE[name](s, back);
  return back;
};

let bad = 0;
for (const seed of SEEDS) {
  // --levered: the player with loans (test/rs-player.mjs), so the holdings loop's steps meet a book
  const start = () => {
    freshTable();
    const g0 = fileSplit(E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls), parcels);
    return process.argv.includes("--levered") ? leverPlayer(E, g0, parcels) : g0;
  };
  // the game in TypeScript alone, month by month
  E.monthStepHook.on = null;
  const want = [];
  let g = start();
  let t = performance.now();
  for (let m = 1; m <= MONTHS; m++) { g = E.advanceMonth(g, parcels, bbls, adjacency); want.push(JSON.stringify(g, replacer)); }
  const tsMs = performance.now() - t;
  // ...and driven by Rust wherever a step is ported
  rs.parcels_load(PARCELS_TEXT);
  rs.adjacency_load(JSON.stringify(adjacency ?? null)); // the lot adjacency a firm's scheme assembles on (state::ADJACENCY)
  E.monthStepHook.on = drive;
  if (HELD) { E.monthMarkHook.ts = markTs; E.monthMarkHook.mark = mark; }
  g = start();
  t = performance.now();
  for (let m = 1; m <= MONTHS; m++) {
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    const out = [];
    diff(JSON.parse(want[m - 1]), JSON.parse(JSON.stringify(g, replacer)), "$", out);
    if (out.length) { bad++; console.error(`FAIL  seed ${seed} month ${g.month}: the Rust-driven month differs\n        ${out.join("\n        ")}`); break; }
  }
  E.monthStepHook.on = null; E.monthMarkHook.ts = null; E.monthMarkHook.mark = null;
  if (process.argv.includes("--split")) for (const sp of g.splits ?? []) console.log(`      --split: ${sp.parent} ${sp.done ? "recorded" : sp.lapsed ? `lapsed (${sp.lapsed})` : "pending"}, ${sp.pieces.filter((q) => parcels[q.bbl]).length} of ${sp.pieces.length} pieces in the table`);
  console.log(`      seed ${seed}: ${MONTHS} month(s), TypeScript ${(tsMs / 1000).toFixed(1)} s, Rust-driven ${((performance.now() - t) / 1000).toFixed(1)} s (${crossings} crossings of the state as JSON${HELD ? ", held in Rust between steps" : ", at every step"})`);
  crossings = 0;
}
console.log(`      ${Object.keys(driven).length} steps driven by Rust: ${Object.entries(driven).map(([k, n]) => `${k} ${n}`).join(", ")}`);
if (bad) { console.error(`rs-drive: ${bad} seed(s) differ`); process.exit(1); }
if (process.argv.includes("--why")) for (const [k, n] of Object.entries(WHY).sort((a, b) => b[1] - a[1])) console.log(`      ${String(n).padStart(4)}  ${k}`);
console.log("rs-drive: months driven by Rust are the months TypeScript plays");
