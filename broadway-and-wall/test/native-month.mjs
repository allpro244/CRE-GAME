// THE MONTH THE DESKTOP APP'S NATIVE ENGINE PLAYS (RUST_PORT_PLAN.md phase 6, PR 3; engine/nativeMonth.ts), proved
// against TypeScript's own month: from the same state, nativeMonth (the page opens the month, the engine holds the
// state and the runner plays it from monthOpens, the state comes back once) and advanceMonth must leave every value
// the same, month after month. The engine here is the WebAssembly build with the native build's calls and strings
// (engine-gd answers them byte for byte: tools/engine-gd-test.mjs).
//
//   node tools/engine-rs.mjs --typed-state <dir>
//   node test/native-month.mjs --typed <dir> [--months 12] [--seeds 550991,12007]
//   node test/native-month.mjs --typed <dir> --ahead   (THE MONTH AHEAD, CPU_USE_REPORT.md fix 2: every month played
//     on a second engine instance as the guess a Month click takes, with guesses from other states played and thrown
//     away between, against TypeScript)
//   node test/native-month.mjs --typed <dir> --chain   (THE HELD STATE, CPU_USE_REPORT.md fix 5: each month from the
//     state nativeMonth returned, which the engine still holds and is not sent again, against TypeScript's month)
//   node test/native-month.mjs --typed <dir> --combo   (THE DESKTOP BUILD: the month natively, the page's reads and
//     actions through the interface switch's Rust, the month's state handed to the page's engine once a month; two
//     engine instances, as the app has two, against TypeScript alone with the same actions between months)
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertFreshBundle } from "./fresh.mjs";
import { buildIfaceBundle, IFACE_BUNDLE } from "./iface-bundle.mjs";

assertFreshBundle();
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TYPED = arg("--typed");
if (!TYPED) { console.error("native-month: --typed <dir> (node tools/engine-rs.mjs --typed-state <dir>)"); process.exit(2); }
// --combo runs in a child with the switch on (it reads its mode as its bundle loads)
if (process.argv.includes("--combo") && !process.env.NATIVE_MONTH_COMBO) {
  if (!buildIfaceBundle()) process.exit(1);
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...process.argv.slice(2)],
    { stdio: "inherit", env: { ...process.env, NATIVE_MONTH_COMBO: "1", BW_IFACE: "rs", RS_ACTION_E: IFACE_BUNDLE } });
  process.exit(r.status ?? 1);
}
const COMBO = !!process.env.NATIVE_MONTH_COMBO;
// the native engine: under --combo a second instance of the build (its own memory, as engine-gd's is its own)
const nativeDir = COMBO ? mkdtempSync(join(tmpdir(), "native-engine-")) : TYPED;
if (COMBO) cpSync(TYPED, nativeDir, { recursive: true });
const rs = createRequire(import.meta.url)(`${nativeDir}/engine_rs.js`);
const E = await import(process.env.RS_ACTION_E ?? "./.engine.mjs");
const { loadCity, appWhere } = await import("./city.mjs");
const { replacer } = await import("./rs-action/common.mjs");
const city = loadCity(0, E.normalizeParcels);
const MONTHS = Number(arg("--months", 12));
const SEEDS = arg("--seeds", "550991,12007").split(",").map(Number);
// the engine's calls, as engine-gd's BwEngine and the Godot shell answer them, asynchronously
const call = async (c, a = "", b = "", n = 0) => {
  switch (c) {
    case "parcels_load": return String(rs.parcels_load(a));
    case "adjacency_load": return String(rs.adjacency_load(a));
    case "month_table": return rs.month_table();
    case "state_hold": holds++; return rs.state_hold(a);
    case "month_run_held": return rs.month_run_held(a, n);
    case "state_held": return rs.state_held();
  }
  return `error: no call ${c}`;
};
let holds = 0;
function firstDiff(a, b, path = "$") {
  if (a === b) return null;
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const d = firstDiff(a[k], b[k], `${path}.${k}`); if (d) return d; }
    return null;
  }
  return `${path}: TypeScript ${JSON.stringify(a)?.slice(0, 80)}, native ${JSON.stringify(b)?.slice(0, 80)}`;
}
let bad = 0, months = 0, msTs = 0, msNative = 0;
if (process.argv.includes("--chain")) {
  for (const seed of SEEDS) {
    const parcels = structuredClone(city.parcels), bbls = [...city.bbls];
    let g = E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
    // two chains from the same opening: TypeScript's months on its own town table, and the native months each from the
    // state the native month before returned (which the engine still holds), as the desktop app plays them
    const tsParcels = structuredClone(parcels), tsBbls = [...bbls];
    let ts = g;
    for (let m = 1; m <= MONTHS; m++) {
      ts = E.advanceMonth(ts, tsParcels, tsBbls, city.adjacency);
      const got = await E.nativeMonth(g, parcels, bbls, city.adjacency, call);
      months++;
      const d = firstDiff(JSON.parse(JSON.stringify(ts, replacer)), JSON.parse(JSON.stringify(got, replacer)));
      if (d) { bad++; console.error(`FAIL  seed ${seed} month ${ts.month}: ${d}`); break; }
      if (got.gameOver) break;
      g = got;
    }
    console.log(`ok    seed ${seed}: ${bad ? "stopped at its first difference" : `${MONTHS} months, each from the state the engine still held, every value the same`}`);
  }
  // the state is sent in once a seed (the opening), not once a month: the held state is what is proved
  if (holds !== SEEDS.length) { bad++; console.error(`FAIL  the state was sent in ${holds} times for ${SEEDS.length} seeds: the held state was not used`); }
  console.log(`${bad ? "FAIL" : "ok  "}  native-month --chain: ${months} months on the held state (the state sent in ${holds} times), ${bad} differ`);
  process.exit(bad ? 1 : 0);
}
if (process.argv.includes("--ahead")) {
  // lane 1, the second engine thread: its own instance of the build (its own town and held state)
  const aheadDir = mkdtempSync(join(tmpdir(), "native-ahead-"));
  cpSync(TYPED, aheadDir, { recursive: true });
  const rs1 = createRequire(import.meta.url)(`${aheadDir}/engine_rs.js`);
  const call1 = async (c, a = "", b = "", n = 0) => {
    switch (c) {
      case "parcels_load": return String(rs1.parcels_load(a));
      case "adjacency_load": return String(rs1.adjacency_load(a));
      case "month_table": return rs1.month_table();
      case "state_hold": return rs1.state_hold(a);
      case "month_run_held": return rs1.month_run_held(a, n);
      case "state_held": return rs1.state_held();
    }
    return `error: no call ${c}`;
  };
  let dropped = 0;
  for (const seed of SEEDS) {
    const parcels = structuredClone(city.parcels), bbls = [...city.bbls];
    let g = E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
    const past = [];
    for (let m = 1; m <= MONTHS; m++) {
      // a guess from another state (a month back: the player changed something), played to its end and thrown away,
      // as state/simClient.ts drops one; its lot cuts must not reach the guess that is used
      if (m % 2 === 0 && past.length) {
        await E.nativeMonthAhead(past[past.length - 1], parcels, city.adjacency, call1);
        E.forgetLaneTown(1);
        dropped++;
      }
      const text = await E.nativeMonthAhead(g, parcels, city.adjacency, call1);
      const want = E.advanceMonth(g, parcels, bbls, city.adjacency);
      const got = E.finishNativeMonth(text, parcels, bbls);
      months++;
      const d = firstDiff(JSON.parse(JSON.stringify(want, replacer)), JSON.parse(JSON.stringify(got, replacer)));
      if (d) { bad++; console.error(`FAIL  seed ${seed} month ${want.month}: ${d}`); break; }
      past.push(g);
      g = want.gameOver ? { ...want, gameOver: null } : want;
    }
    console.log(`ok    seed ${seed}: ${bad ? "stopped at its first difference" : `${MONTHS} months ahead, every value the same`}`);
  }
  console.log(`${bad ? "FAIL" : "ok  "}  native-month --ahead: ${months} months played ahead on a second engine and used, ${dropped} guesses thrown away between, ${bad} differ`);
  process.exit(bad ? 1 : 0);
}
if (COMBO) {
  // the page's engine: the interface switch's Rust (the typed build's first instance), on the page's town
  const page = createRequire(import.meta.url)(`${TYPED}/engine_rs.js`);
  if (E.ifaceMode() !== "rs") { console.error("native-month --combo: the switch is not on"); process.exit(1); }
  let actions = 0;
  for (const seed of SEEDS) {
    const parcels = structuredClone(city.parcels), bbls = [...city.bbls];
    E.install(page, { parcels: () => parcels, adjacency: () => city.adjacency ?? null, cuts: () => 0 });
    E.ifaceBypass(true);
    let g = E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
    for (const l of g.listings.filter((x) => (E.resolveRec(parcels, g, x.bbl)?.bldgArea ?? 0) > 20000 && x.ask < g.cash * 0.3).slice(0, 2)) {
      const r = E.executePurchase(g, parcels, l.bbl, l.ask, "cash", false, 1);
      if (!r.err) g = r.s;
    }
    E.ifaceBypass(false);
    let ts = g, app = g;
    // the player's month between months: the line drawn and part repaid, auto-lease and a leasing hold on a deed,
    // the smallest lease; each a store action the switch answers in Rust; and a read
    const play = (s, m) => {
      const b = Object.keys(s.holdings)[0];
      let x = s;
      x = E.drawLoc(x, parcels, 250_000).s;
      x = E.repayLoc(x, 100_000).s;
      if (b) { x = E.setAutoLease(x, parcels, b, m % 2 === 0); x = E.setLeasingHold(x, b, m % 3 === 0); }
      x = E.setMinLeaseSfAll(x, 1000 + 500 * (m % 3));
      E.locRate(x);
      return x;
    };
    for (let m = 1; m <= MONTHS; m++) {
      let t = performance.now();
      E.ifaceBypass(true);
      ts = E.advanceMonth(ts, parcels, bbls, city.adjacency);
      ts = play(ts, m);
      E.ifaceBypass(false);
      msTs += performance.now() - t;
      t = performance.now();
      const before = Object.values(E.ifaceReport()).reduce((a, c) => a + c.rs, 0);
      app = await E.nativeMonth(app, parcels, bbls, city.adjacency, call, (s, text) => { if (!E.ifaceAdopt(s, text)) { bad++; console.error("FAIL  the page's engine did not take the month's state"); } });
      E.ifaceState(app);
      const crossed = Object.values(E.ifaceReport()).reduce((a, c) => a + c.crossings, 0);
      app = play(app, m);
      E.ifaceState(app);
      msNative += performance.now() - t;
      const rep = E.ifaceReport();
      const answered = Object.values(rep).reduce((a, c) => a + c.rs, 0) - before;
      const fell = Object.entries(rep).flatMap(([n, c]) => Object.entries(c.fell).map(([k, v]) => `${n} ${k} ${v}`));
      if (fell.length) { bad++; console.error(`FAIL  seed ${seed} month ${m}: a call fell through to TypeScript: ${fell.join("; ")}`); }
      // the first action of the month crosses nothing: the page's engine already holds the month's state
      if (Object.values(E.ifaceReport()).reduce((a, c) => a + c.crossings, 0) !== crossed) { bad++; console.error(`FAIL  seed ${seed} month ${m}: the switch crossed the state again after the month was handed to it`); }
      actions += answered;
      months++;
      const d = firstDiff(JSON.parse(JSON.stringify(ts, replacer)), JSON.parse(JSON.stringify(app, replacer)));
      if (d) { bad++; console.error(`FAIL  seed ${seed} month ${m}: ${d}`); break; }
      if (ts.gameOver) { ts = { ...ts, gameOver: null }; app = { ...app, gameOver: null }; }
    }
    console.log(`ok    seed ${seed}: ${MONTHS} months, the month native and the player's actions in the page's Rust, every value as TypeScript's`);
  }
  if (!actions) { bad++; console.error("FAIL  no action was answered by Rust: the proof says nothing"); }
  console.log(`${bad ? "FAIL" : "ok  "}  native-month --combo: ${months} months with ${actions} calls answered by the page's Rust between them, against TypeScript, ${bad} differ; TypeScript ${(msTs / 1000).toFixed(1)} s, the two engines ${(msNative / 1000).toFixed(1)} s (WebAssembly here)`);
  process.exit(bad ? 1 : 0);
}
for (const seed of SEEDS) {
  // each seed its own town table: a lot split writes it
  const parcels = structuredClone(city.parcels), bbls = [...city.bbls];
  let g = E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
  for (let m = 1; m <= MONTHS; m++) {
    let t = performance.now();
    const want = E.advanceMonth(g, parcels, bbls, city.adjacency);
    msTs += performance.now() - t;
    t = performance.now();
    const got = await E.nativeMonth(g, parcels, bbls, city.adjacency, call);
    msNative += performance.now() - t;
    months++;
    const a = JSON.parse(JSON.stringify(want, replacer)), b = JSON.parse(JSON.stringify(got, replacer));
    const d = firstDiff(a, b);
    if (d) { bad++; console.error(`FAIL  seed ${seed} month ${want.month}: ${d}`); break; }
    g = want.gameOver ? { ...want, gameOver: null } : want;
  }
  console.log(`ok    seed ${seed}: ${bad ? "stopped at its first difference" : `${MONTHS} months, every value the same`}`);
}
// a Year click: nativeSpan against advanceUntilAttention, the same stop and the same state. From each seed's opening,
// and from a purse that has bought two buildings (their tenants' letters and asks stop a span early): the stop path
// must be seen taken, or the proof says nothing about it
let spans = 0, stopped = 0;
for (const seed of SEEDS) for (const buy of [false, true]) {
  const parcels = structuredClone(city.parcels), bbls = [...city.bbls];
  let g = E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
  if (buy) {
    for (const l of g.listings.filter((x) => (E.resolveRec(parcels, g, x.bbl)?.bldgArea ?? 0) > 20000 && x.ask < g.cash * 0.3).slice(0, 2)) {
      const r = E.executePurchase(g, parcels, l.bbl, l.ask, "cash", false, 1);
      if (!r.err) g = r.s;
    }
  }
  const want = E.advanceUntilAttention(g, structuredClone(parcels), [...bbls], city.adjacency, MONTHS);
  const got = await E.nativeSpan(g, parcels, bbls, city.adjacency, MONTHS, undefined, call);
  spans++;
  const head = (r) => JSON.stringify({ months: r.months, reason: r.reason, key: r.key, critical: r.critical });
  const d = head(want) !== head(got) ? `stop: TypeScript ${head(want)}, native ${head(got)}` : firstDiff(JSON.parse(JSON.stringify(want.s, replacer)), JSON.parse(JSON.stringify(got.s, replacer)));
  if (got.reason) stopped++;
  if (d) { bad++; console.error(`FAIL  seed ${seed}${buy ? " (bought two)" : ""} span: ${d}`); }
  else console.log(`ok    seed ${seed}${buy ? " (bought two)" : ""}: a span of up to ${MONTHS} months stopped as TypeScript's (${head(got)}), every value the same`);
}
if (!stopped) { bad++; console.error("FAIL  no span stopped early: the stop path was never taken"); }
console.log(`${bad ? "FAIL" : "ok  "}  native-month: ${spans} spans (${stopped} stopped early), and`);
console.log(`${bad ? "FAIL" : "ok  "}  native-month: ${months} months played by nativeMonth against advanceMonth, ${bad} differ; TypeScript ${(msTs / 1000).toFixed(1)} s, the engine with its crossings ${(msNative / 1000).toFixed(1)} s (WebAssembly here)`);
process.exit(bad ? 1 : 0);
