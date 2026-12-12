// THE REFEREE FOR PERFORMANCE WORK.
//
// A speed-up is only a speed-up if it computes the same game. This runs the
// engine N months from fixed seeds on the reference test city and hashes the
// WHOLE state (and the parcel table, which the engine also writes) after every
// month, with a serializer that tells -0 from 0 and NaN from null, so a single
// changed bit anywhere moves the hash. It also times each month.
//
//   pnpm engine && pnpm -s exec node tools/perf-identical.mjs            compare against the saved baseline
//   pnpm engine && pnpm -s exec node tools/perf-identical.mjs --save     write the baseline (only from code you trust)
//   MONTHS=36 SEEDS=550991,12007 ...                                     the defaults
//   COLD=1 ...                    the months as the browser closes them: the opening in
//                                  this instance, then the state (and the parcel table)
//                                  copied by v8 serialisation into a NEW instance of the
//                                  bundle, which closes every month (the sim worker never
//                                  ran the opening). Its own baseline key ("|cold"). With
//                                  no module memo leaking out of the opening its hashes
//                                  equal the plain run's (test/worker-determinism.mjs).
//   PERF_IGNORE=record,fc ...      a read-only PR's new state: these keys are left
//                                  out of the hash wherever they sit (the object's key
//                                  count too), so new bookkeeping beside an unchanged
//                                  game still passes. Name only keys the PR adds.
//   OMIT=rivals.*.mind.v,news.*.text ...
//                                  a PR that is identical except for named fields: each
//                                  dotted path (from the game state; `*` is any one key or
//                                  array index; `parcels.` starts at the parcel table) is
//                                  left out of the hash, its parent's key count too. The
//                                  omitted fields changed, so the saved baseline cannot
//                                  be used: the omit set keys its own baseline. Run
//                                  `OMIT=<paths> ... --save` on the base commit, then
//                                  `OMIT=<paths> ...` on the PR (step10-final, 10.00).
//
// The baseline lives in tools/perf-identical.baseline.json. If a hash moves, a
// number changed: the optimisation is wrong, whatever the timing says.
import { assertFreshBundle } from "../test/fresh.mjs";
assertFreshBundle();
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import v8 from "node:v8";
import { performance } from "node:perf_hooks";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, "..", "test", ".engine.mjs"));
const COLD = process.env.COLD === "1";
// a second instance of the bundle per town, with module state of its own (test/memo-purity.mjs does the same)
const monthsEngine = async (seed) => COLD ? import(pathToFileURL(join(HERE, "..", "test", ".engine.mjs")).href + `?cold${seed}`) : E;
const { loadCity } = await import(join(HERE, "..", "test", "city.mjs"));

const MONTHS = Number(process.env.MONTHS ?? 36);
const SEEDS = (process.env.SEEDS ?? "550991,12007").split(",").map(Number);
const SAVE = process.argv.includes("--save");
const BASE = join(HERE, "perf-identical.baseline.json");

// Exact, order-preserving serialisation. Insertion order is part of the state
// (it decides iteration order downstream), so keys are NOT sorted.
const IGNORE = new Set((process.env.PERF_IGNORE ?? "").split(",").map((k) => k.trim()).filter(Boolean));
if (IGNORE.size) console.log(`PERF_IGNORE: ${[...IGNORE].join(", ")} left out of the hash`);
// OMIT paths, split into segments. `omit` below is the list of path tails
// still live at the current node (null when none, the fast path), so the
// walk costs nothing extra when OMIT is unset.
const OMIT = [...new Set((process.env.OMIT ?? "").split(",").map((k) => k.trim()).filter(Boolean))].sort();
if (OMIT.length) console.log(`OMIT: ${OMIT.join(", ")} left out of the hash`);
const omitPaths = OMIT.map((p) => p.split("."));
const rootOmit = (root) => {
  const tails = omitPaths.filter((p) => (root === "parcels") === (p[0] === "parcels")).map((p) => (root === "parcels" ? p.slice(1) : p));
  return tails.length ? tails : null;
};
/** The tails live below child `k`, or true when `k` itself is omitted. */
function stepOmit(omit, k) {
  let next = null;
  for (const p of omit) {
    if (p[0] !== "*" && p[0] !== k) continue;
    if (p.length === 1) return true;
    (next ??= []).push(p.slice(1));
  }
  return next;
}
function feed(h, v, seen, omit = null) {
  if (v === null) return h.update("n");
  switch (typeof v) {
    case "number":
      return h.update(Object.is(v, -0) ? "d-0;" : `d${v};`);
    case "string": return h.update(`s${v.length}:${v}`);
    case "boolean": return h.update(v ? "T" : "F");
    case "undefined": return h.update("u");
    case "bigint": return h.update(`b${v};`);
    case "function": return h.update("f");
    case "object": break;
    default: return h.update("?");
  }
  if (seen.has(v)) { h.update("@"); }
  seen.add(v);
  if (omit) {
    // the same walk, with the omitted children dropped (and not counted)
    if (Array.isArray(v) || ArrayBuffer.isView(v)) {
      const kept = [];
      for (let i = 0; i < v.length; i++) { const o = stepOmit(omit, String(i)); if (o !== true) kept.push([v[i], o]); }
      h.update(Array.isArray(v) ? `[${kept.length}` : `A${v.constructor.name}${kept.length}`);
      for (const [x, o] of kept) feed(h, x, seen, o);
      if (Array.isArray(v)) h.update("]");
    } else if (v instanceof Map) {
      const kept = [];
      for (const [k, x] of v) { const o = stepOmit(omit, String(k)); if (o !== true) kept.push([k, x, o]); }
      h.update(`M${kept.length}`);
      for (const [k, x, o] of kept) { feed(h, k, seen); feed(h, x, seen, o); }
    } else if (v instanceof Set) {
      h.update(`S${v.size}`);
      for (const x of v) feed(h, x, seen);
    } else {
      const ks = [];
      for (const k of Object.keys(v)) { if (IGNORE.has(k)) continue; const o = stepOmit(omit, k); if (o !== true) ks.push([k, o]); }
      h.update(`{${ks.length}`);
      for (const [k, o] of ks) { h.update(`k${k.length}:${k}`); feed(h, v[k], seen, o); }
      h.update("}");
    }
  } else if (Array.isArray(v)) {
    h.update(`[${v.length}`);
    for (let i = 0; i < v.length; i++) feed(h, v[i], seen);
    h.update("]");
  } else if (v instanceof Map) {
    h.update(`M${v.size}`);
    for (const [k, x] of v) { feed(h, k, seen); feed(h, x, seen); }
  } else if (v instanceof Set) {
    h.update(`S${v.size}`);
    for (const x of v) feed(h, x, seen);
  } else if (ArrayBuffer.isView(v)) {
    h.update(`A${v.constructor.name}${v.length}`);
    for (let i = 0; i < v.length; i++) feed(h, v[i], seen);
  } else {
    const ks = IGNORE.size ? Object.keys(v).filter((k) => !IGNORE.has(k)) : Object.keys(v);
    h.update(`{${ks.length}`);
    for (const k of ks) { h.update(`k${k.length}:${k}`); feed(h, v[k], seen); }
    h.update("}");
  }
  seen.delete(v);
}
// the roots are (state, parcels): OMIT paths start at the state, `parcels.` at the parcel table
const ROOT_OMIT = [rootOmit("state"), rootOmit("parcels")];
const hashOf = (...vs) => {
  const h = createHash("sha256");
  vs.forEach((v, i) => feed(h, v, new Set(), ROOT_OMIT[i] ?? null));
  return h.digest("hex").slice(0, 16);
};

const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const out = {};
const times = [];
const starts = [];
for (const seed of SEEDS) {
  const parcels = JSON.parse(JSON.stringify(P0));
  const hs = [];
  let t0 = performance.now();
  let g = E.newGame(seed, parcels);
  const tNew = performance.now() - t0;
  t0 = performance.now();
  g = E.firstListings(g, parcels, bbls);
  const tFirst = performance.now() - t0;
  starts.push({ seed, newGame: tNew, firstListings: tFirst });
  hs.push(hashOf(g, parcels));
  let P = parcels;
  const M = await monthsEngine(seed);
  if (COLD) [g, P] = [v8.deserialize(v8.serialize(g)), v8.deserialize(v8.serialize(parcels))];
  for (let m = 0; m < MONTHS; m++) {
    const t0 = performance.now();
    g = M.advanceMonth(g, P, bbls, adjacency);
    times.push(performance.now() - t0);
    hs.push(hashOf(g, P));
  }
  out[seed] = hs;
}

const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const steady = times.filter((_, i) => i % MONTHS !== 0);
console.log(`${Object.keys(P0).length ?? "?"} parcels, ${SEEDS.length} seeds x ${MONTHS} months`);
if (steady.length) console.log(`ms/month  median ${q(steady, 0.5).toFixed(1)}  p90 ${q(steady, 0.9).toFixed(1)}  mean ${(steady.reduce((a, b) => a + b, 0) / steady.length).toFixed(1)}  total ${(times.reduce((a, b) => a + b, 0) / 1000).toFixed(2)}s`);

for (const st of starts) console.log(`start seed ${st.seed}: newGame ${st.newGame.toFixed(0)} ms, firstListings ${st.firstListings.toFixed(0)} ms, total ${(st.newGame + st.firstListings).toFixed(0)} ms`);
const key = `${MONTHS}:${SEEDS.join(",")}${OMIT.length ? `|omit=${OMIT.join(",")}` : ""}${COLD ? "|cold" : ""}`;
if (SAVE) {
  const all = existsSync(BASE) ? JSON.parse(readFileSync(BASE, "utf8")) : {};
  all[key] = out;
  writeFileSync(BASE, JSON.stringify(all, null, 1));
  console.log(`baseline saved for ${key}`);
} else {
  const all = existsSync(BASE) ? JSON.parse(readFileSync(BASE, "utf8")) : {};
  const want = all[key];
  if (!want) { console.log(`no baseline for ${key}; run with --save on trusted code${OMIT.length ? " (the same OMIT, on the base commit)" : ""}`); process.exit(2); }
  let bad = 0;
  for (const seed of SEEDS) {
    const i = out[seed].findIndex((h, j) => h !== want[seed]?.[j]);
    if (i >= 0) { bad++; console.log(`FAIL  seed ${seed}: state differs from month ${i - 1 < 0 ? "start" : i}`); }
    else console.log(`PASS  seed ${seed}: ${out[seed].length} states identical`);
  }
  process.exit(bad ? 1 : 0);
}
