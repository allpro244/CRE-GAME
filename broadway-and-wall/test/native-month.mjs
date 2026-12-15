// THE MONTH THE DESKTOP APP'S NATIVE ENGINE PLAYS (RUST_PORT_PLAN.md phase 6, PR 3; engine/nativeMonth.ts), proved
// against TypeScript's own month: from the same state, nativeMonth (the page opens the month, the engine holds the
// state and the runner plays it from monthOpens, the state comes back once) and advanceMonth must leave every value
// the same, month after month. The engine here is the WebAssembly build with the native build's calls and strings
// (engine-gd answers them byte for byte: tools/engine-gd-test.mjs).
//
//   node tools/engine-rs.mjs --typed-state <dir>
//   node test/native-month.mjs --typed <dir> [--months 12] [--seeds 550991,12007]
import { createRequire } from "node:module";
import { assertFreshBundle } from "./fresh.mjs";

assertFreshBundle();
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TYPED = arg("--typed");
if (!TYPED) { console.error("native-month: --typed <dir> (node tools/engine-rs.mjs --typed-state <dir>)"); process.exit(2); }
const rs = createRequire(import.meta.url)(`${TYPED}/engine_rs.js`);
const E = await import("./.engine.mjs");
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
    case "state_hold": return rs.state_hold(a);
    case "month_run_held": return rs.month_run_held(a, n);
    case "state_held": return rs.state_held();
  }
  return `error: no call ${c}`;
};
function firstDiff(a, b, path = "$") {
  if (a === b) return null;
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const d = firstDiff(a[k], b[k], `${path}.${k}`); if (d) return d; }
    return null;
  }
  return `${path}: TypeScript ${JSON.stringify(a)?.slice(0, 80)}, native ${JSON.stringify(b)?.slice(0, 80)}`;
}
let bad = 0, months = 0, msTs = 0, msNative = 0;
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
