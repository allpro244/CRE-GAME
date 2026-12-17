// THE INTERFACE SWITCH (RUST_PORT_PLAN.md, the interface switch; src/iface): the wrappers the interface imports
// through vite.config.ts's plugin, proved on the engine itself.
//
//   (a) src/iface/gen is what tools/rs-iface-gen.mjs writes from the engine's signatures and Rust's arms;
//   (c) off (`ts`, the default): every wrapper IS the engine's function, so the game runs exactly as before;
//   (d) on with no engine: every call falls through to TypeScript and answers what TypeScript answers, counted.
//   (b) on with the typed Rust engine (--typed <dir>): the same cases answered by Rust through the switch, compared
//       with TypeScript's as the screen sees them (Infinity, -0, NaN and undefined apart); every reason a call did not
//       reach Rust is printed, and a wrapped function the cases call that Rust never answered fails.
//   (e) the identity rules: a refusal hands back the very state object it was given, and a read on the held state
//       does not cross again.
//   (s) shadow: both engines on every case; no difference, and every TypeScript read that wrote its state listed.
// Each case's `ts` lambda (test/rs-action/<module>.mjs) calls `E.f(...)` as a screen does, once on the engine (the
// bypass) and once through the switch, on copies of the same state.
//
// The bundle is the harness's engine (test/.entry.ts) with the wrappers exported over it, one engine instance.
//
//   node test/rs-iface.mjs [--typed <dir>] [--months 1] [--seeds 550991] [--modes ts,none,rs,shadow] [--shard i/n]
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildIfaceBundle, IFACE_BUNDLE } from "./iface-bundle.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, "..");
const GEN = join(APP, "src", "iface", "gen");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BUNDLE = IFACE_BUNDLE;

if (!process.env.RS_IFACE_CHILD) {
  // (a)
  const g = spawnSync(process.execPath, [join(APP, "tools", "rs-iface-gen.mjs"), "--check"], { stdio: "inherit" });
  if (g.status) process.exit(1);
  // the bundle: the engine, the wrappers over it, the switch's own calls
  if (!buildIfaceBundle()) process.exit(1);
  // each mode in its own process: the switch reads its mode once, as the page does
  let bad = 0;
  // --modes ts,none,rs,shadow: the runs to make (CI gives each its own job: the whole does not fit one)
  const want = arg("--modes")?.split(",");
  const runs = [["ts", "ts"], ["none", "rs"], ...(arg("--typed") ? [["rs", "rs"], ["shadow", "shadow"]] : [])]
    .filter(([child]) => !want || want.includes(child));
  if (!runs.length) { console.error(`rs-iface: --modes ${want} names no run (ts, none; rs and shadow need --typed)`); process.exit(2); }
  for (const [child, mode] of runs) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...process.argv.slice(2)],
      { stdio: "inherit", env: { ...process.env, RS_IFACE_CHILD: child, BW_IFACE: mode, RS_ACTION_E: BUNDLE } });
    if (r.status) bad++;
  }
  console.log(bad ? "rs-iface: FAILED" : `rs-iface: the interface switch is the engine when off, TypeScript's answer when nothing answers in Rust${arg("--typed") ? ", and Rust's answer is TypeScript's through it" : ""}`);
  process.exit(bad ? 1 : 0);
}

// ---- in the child: RS_IFACE_CHILD is the run (ts, none: on with no engine, rs, shadow) ----
const MODE = process.env.RS_IFACE_CHILD;
const { ACTIONS, E, parcels, bbls, adjacency, appWhere, city, reseed, replacer, reviver } = await import("./rs-action/common.mjs");
if (E.ifaceMode() !== process.env.BW_IFACE) { console.error(`FAIL  the switch reads mode ${E.ifaceMode()}, asked ${process.env.BW_IFACE}`); process.exit(1); }
/** The Rust engine the switch is installed with (rs, shadow). */
let RS = null;
if (MODE === "rs" || MODE === "shadow") {
  const { createRequire } = await import("node:module");
  RS = createRequire(import.meta.url)(`${arg("--typed")}/engine_rs.js`);
  E.install(RS, { parcels: () => parcels, adjacency: () => adjacency ?? null, cuts: () => 0 });
}
const NAMES = readdirSync(GEN).flatMap((f) => [...readFileSync(join(GEN, f), "utf8").matchAll(/^export const (\w+):/gm)].map((m) => m[1]));

if (MODE === "ts") {
  // (c)
  const not = NAMES.filter((n) => E[n] !== E.__ts[n]);
  if (not.length) { console.error(`FAIL  off, ${not.length} wrapper(s) are not the engine's function: ${not.slice(0, 8).join(", ")}`); process.exit(1); }
  console.log(`ok    off: all ${NAMES.length} wrappers are the engine's own functions`);
  process.exit(0);
}

// (d), (b), (s): every rs-action case through the switch, against the engine itself
const MODULES = readdirSync(join(HERE, "rs-action")).filter((f) => f.endsWith(".mjs") && f !== "common.mjs");
for (const m of MODULES) Object.assign(ACTIONS, (await import(`./rs-action/${m}`)).default);
const MONTHS = Number(arg("--months", 1));
// --shard i/n: every n-th rs-action entry from the i-th (CI splits the Rust and shadow runs across jobs)
const SHARD = (arg("--shard") ?? "0/1").split("/").map(Number);
// --actions a,b: only those (a quick check of a few wrappers)
const ONLY = arg("--actions")?.split(",");
const SHARDED = Object.entries(ACTIONS).filter(([n], i) => i % SHARD[1] === SHARD[0] && (!ONLY || ONLY.includes(n)));
const SEEDS = arg("--seeds", "550991").split(",").map(Number);
// a value as the screen gets it: Infinity, -0, NaN and undefined told apart from null and 0 (the switch's own)
const shown = E.shown;
let checked = 0, bad = 0, sameObj = 0, heldReads = 0;
// (s) the write detector can fire: a read wrapped by the switch that writes the state it was handed (the #1382 kind;
// the engine's own known one, unitStatus, now reads on a copy) must be reported, and the report starts clean after
if (MODE === "shadow") {
  const probe = E.via("probeWrites", (st) => { st.probeWrote = true; return 1; }, { ret: "read", args: ["state"] });
  probe({ month: 1 });
  const c = E.ifaceReport().probeWrites;
  if (!(c?.wrote === 1)) { bad++; console.error(`FAIL  shadow: a read that wrote its state was not reported (${JSON.stringify(c)})`); }
  else console.log(`ok    shadow: a read that writes its state is reported (${c.diffs[0]?.path})`);
  E.ifaceReset();
}
// THE CREATION CHAIN as the town worker calls it (state/townWorker.ts): firstListings(newGame(...)), the engine's own
// against the switch's; in rs, newGame made in Rust and held, and firstListings answered on it with no crossing. First,
// so a Rust panic later in the replay cannot leave it without an engine; and each side on its own copy of the table
// (firstListings writes it: a lot's conversion), the game's own town installed again after, so the replay's town is
// the same in both engines
for (const seed of SEEDS) {
  const before = MODE === "rs" ? structuredClone(E.ifaceReport()) : null;
  const tsTable = JSON.parse(JSON.stringify(parcels)), rsTable = JSON.parse(JSON.stringify(parcels));
  if (RS) E.install(RS, { parcels: () => rsTable, adjacency: () => adjacency ?? null, cuts: () => 0 });
  E.ifaceBypass(true);
  const want = E.firstListings(E.newGame(seed + 7, tsTable, 3_000_000, undefined, appWhere(city)), tsTable, Object.keys(tsTable));
  E.ifaceBypass(false);
  const got = E.firstListings(E.newGame(seed + 7, rsTable, 3_000_000, undefined, appWhere(city)), rsTable, Object.keys(rsTable));
  if (RS) E.install(RS, { parcels: () => parcels, adjacency: () => adjacency ?? null, cuts: () => 0 });
  checked++;
  // the whole game as it crosses (JSON: no -0), value for value, and every map in TypeScript's order where Rust's is
  // sorted (serde_json's Map: a map a later step walks); a record's field order is its type's (Rust writes a state in
  // its struct's order) and means nothing
  const wa = JSON.parse(JSON.stringify(want, replacer)), ga = JSON.parse(JSON.stringify(got, replacer));
  const ord = [];
  const order = (a, b, path) => {
    if (ord.length >= 4 || !a || !b || typeof a !== "object" || typeof b !== "object") return;
    if (Array.isArray(a)) { if (Array.isArray(b)) for (let i = 0; i < Math.min(a.length, b.length); i++) order(a[i], b[i], `${path}[${i}]`); return; }
    const ka = Object.keys(a).filter((k) => k in b), kb = Object.keys(b).filter((k) => k in a);
    if (kb.length > 1 && kb.every((k, i) => !i || kb[i - 1] < k) && ka.join() !== kb.join() && !path.endsWith(".mind.horizon")) ord.push(path);
    for (const k of ka) order(a[k], b[k], `${path}.${k}`);
  };
  order(wa, ga, "$");
  if (shown(wa) !== shown(ga) || ord.length) { bad++; console.error(`FAIL  seed ${seed + 7} firstListings(newGame(...)) through the switch differs from the engine's${ord.length ? ` (maps sorted in Rust: ${ord.join(", ")})` : ""}`); }
  if (MODE === "rs") {
    const now = E.ifaceReport(), d = (n, k) => (now[n]?.[k] ?? 0) - (before[n]?.[k] ?? 0);
    if (d("newGame", "rs") !== 1 || d("firstListings", "rs") !== 1) { bad++; console.error(`FAIL  the creation chain: newGame answered by Rust ${d("newGame", "rs")}, firstListings ${d("firstListings", "rs")} (each once)`); }
    else if (d("firstListings", "crossings") !== 0) { bad++; console.error(`FAIL  the creation chain: firstListings crossed ${d("firstListings", "crossings")} time(s) on the state newGame left held`); }
    else console.log(`ok    seed ${seed + 7}: firstListings(newGame(...)) made in Rust, the same game, 0 crossings between`);
  }
}
for (const seed of SEEDS) {
  let g = E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
  for (let m = 0; m <= MONTHS; m++) {
    if (m > 0) { E.ifaceBypass(true); g = E.advanceMonth(g, parcels, bbls, adjacency); E.ifaceBypass(false); }
    const text = JSON.stringify(g, replacer);
    // each case's state as the game loads one (JSON writes an open owner clock, negs[].T = Infinity, as null; the
    // load puts it back, as the switch does with a state Rust hands back: RUST_PORT_PLAN.md, the switch-on)
    const load = () => { const st = JSON.parse(text, reviver); E.migrateNegs(st); return st; };
    for (const [name, A] of SHARDED) {
      if (!A.ts) continue;
      { let h = 0x811c9dc5; for (const c of `${name}|${seed}|${g.month}|0`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0; reseed(h); }
      E.ifaceBypass(true);
      let cs;
      try { cs = A.cases(load()).slice(0, 3); } catch { cs = []; }
      E.ifaceBypass(false);
      for (const args of cs) {
        const run = (bypass, st = load()) => {
          E.ifaceBypass(bypass);
          E.ifaceState(st);
          try { return { st, v: A.ts(st, args) }; } catch (e) { return { st, e: String(e?.message ?? e) }; } finally { E.ifaceBypass(false); }
        };
        const w = run(true), gt = run(false);
        const want = shown({ v: w.v, e: w.e }), got = shown({ v: gt.v, e: gt.e });
        checked++;
        if (want !== got) { bad++; console.error(`FAIL  seed ${seed} month ${g.month} ${name}(${JSON.stringify(args).slice(0, 60)}): through the switch ${got.slice(0, 160)} where the engine gave ${want.slice(0, 160)}`); }
        if (MODE === "rs") {
          // (e) a refusal that hands back the state it was given hands back that very object
          if (w.v?.s === w.st && gt.v?.s !== gt.st) { bad++; console.error(`FAIL  ${name}(${JSON.stringify(args).slice(0, 60)}): TypeScript handed back its state object, the switch another`); }
          else if (w.v?.s === w.st) sameObj++;
          // (e) a read asked again on the state now held does not cross
          if (A.read) {
            const before = Object.values(E.ifaceReport()).reduce((n, c) => n + c.crossings, 0);
            run(false, gt.st);
            const after = Object.values(E.ifaceReport()).reduce((n, c) => n + c.crossings, 0);
            if (after !== before) { bad++; console.error(`FAIL  ${name}: a read on the held state crossed again`); } else heldReads++;
          }
        }
      }
    }
  }
}
const rep = E.ifaceReport();
const calls = Object.values(rep).reduce((a, c) => a + c.calls, 0);
if (!calls) { bad++; console.error("FAIL  no call went through the switch: the replay measured nothing"); }
const leak = Object.keys(rep).filter((n) => !NAMES.includes(n));
if (leak.length) { bad++; console.error(`FAIL  the report names functions the switch does not wrap: ${leak.join(", ")}`); }
if (MODE === "none") {
  // every call through the switch counted, and fell through for want of an engine
  const fellOther = Object.entries(rep).filter(([, c]) => Object.keys(c.fell).some((k) => k !== "no engine"));
  if (fellOther.length) { bad++; console.error(`FAIL  calls fell through for another reason: ${fellOther.map(([n, c]) => `${n} ${JSON.stringify(c.fell)}`).join("; ")}`); }
  console.log(`${bad ? "FAIL" : "ok  "}  on, no engine: ${checked} cases through the switch answer as the engine does; ${calls} calls to ${Object.keys(rep).length} of the ${NAMES.length} wrapped functions, each counted "no engine"`);
  process.exit(bad ? 1 : 0);
}
// (b), (s): every reason a call did not reach Rust, and every function the cases called that Rust never answered
const answered = Object.values(rep).reduce((a, c) => a + c.rs, 0);
const why = {};
for (const [n, c] of Object.entries(rep)) for (const [k, m] of Object.entries(c.fell)) (why[k] ??= []).push(`${n} ${m}`);
for (const [k, v] of Object.entries(why).sort()) console.log(`      fell through, ${k}: ${v.join(", ")}`);
const never = Object.entries(rep).filter(([, c]) => !c.rs).map(([n]) => n);
if (never.length) { bad++; console.error(`FAIL  called through the switch and never answered by Rust: ${never.join(", ")}`); }
if (MODE === "shadow") {
  const differ = Object.entries(rep).filter(([, c]) => c.differ);
  for (const [n, c] of differ) { bad++; console.error(`FAIL  shadow: ${n} differs ${c.differ} of ${c.rs}: ${c.diffs.map((d) => `${d.path} ts ${d.ts} rs ${d.rs}`).join("; ")}`); }
  // a TypeScript read that changed its state: reported (the #1382 kind), not failed, so each one found is listed
  for (const [n, c] of Object.entries(rep).filter(([, c]) => c.wrote)) console.log(`note  shadow: TypeScript's ${n} wrote the state it was handed ${c.wrote} time(s): ${c.diffs.filter((d) => d.path.startsWith("wrote")).map((d) => d.path).join(", ")}`);
  const ms = Object.values(rep).reduce((a, c) => [a[0] + c.tsMs, a[1] + c.rsMs], [0, 0]);
  console.log(`${bad ? "FAIL" : "ok  "}  shadow: ${answered} of ${calls} calls answered by both engines, ${Object.values(rep).reduce((a, c) => a + c.same, 0)} the same; TypeScript ${(ms[0] / 1000).toFixed(1)} s, Rust ${(ms[1] / 1000).toFixed(1)} s with its crossings`);
} else {
  console.log(`${bad ? "FAIL" : "ok  "}  on, Rust: ${checked} cases answer through the switch as the engine does; ${answered} of ${calls} calls answered by Rust (${Object.values(rep).filter((c) => c.rs).length} of the ${NAMES.length} wrapped functions); ${sameObj} refusals handed back their own state object; ${heldReads} reads asked again on the held state crossed 0 times`);
}
process.exit(bad ? 1 : 0);
