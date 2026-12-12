// EVERY ARGUMENT A RUN FEEDS V8'S MATH, CHECKED AGAINST THE RUST ENGINE'S (RUST_PORT_PLAN.md, phase 0 step 3).
//
//   pnpm engine:rs && pnpm engine && node tools/math-args.mjs [--years 20] [--seed 550991]
//
// Wraps Math.pow/exp/log/hypot/cbrt/log1p/expm1/cos/sin/atan2/tanh/log2/log10
// before the engine loads, runs a game (a new town, `--years` of months), and
// hands every call's arguments and V8's answer to engine-rs/src/fmath.rs in
// batches of a million: every call is compared, not a sample. (`x ** y`
// cannot be wrapped; the engine writes it only as `** 2`, which V8 and the
// Rust both answer as x*x.) Exit 1 on any difference.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = join(dirname(fileURLToPath(import.meta.url)), "..", "test");
const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const YEARS = Number(flag("years", 20)), SEED = Number(flag("seed", 550991));

const ONE = ["exp", "log", "cbrt", "log1p", "expm1", "cos", "sin", "tanh", "log2", "log10", "atan"];
const TWO = ["pow", "atan2"];
const CHUNK = 1 << 20;
const logs = {};
let rs = null;
const counts = {}, diffs = [];
function flush(op) {
  const L = logs[op];
  if (!L.n) return;
  const a = L.a.subarray(0, L.n), b = L.b.subarray(0, L.n), want = L.r.subarray(0, L.n);
  const got = rs.math_batch(op === "hypot2" ? "hypot" : op, a, TWO.includes(op) || op === "hypot2" ? b : new Float64Array(0));
  for (let i = 0; i < L.n; i++) {
    if (!Object.is(want[i], got[i]) && !(Number.isNaN(want[i]) && Number.isNaN(got[i]))) {
      if (diffs.length < 20) diffs.push(`${op}(${a[i]}${TWO.includes(op) ? ", " + b[i] : ""}) V8 ${want[i]} Rust ${got[i]}`);
      else diffs.length++;
    }
  }
  counts[op] = (counts[op] ?? 0) + L.n;
  L.n = 0;
}
const hypotN = [];
function wrap(op, two) {
  const orig = Math[op];
  logs[op] = { a: new Float64Array(CHUNK), b: new Float64Array(CHUNK), r: new Float64Array(CHUNK), n: 0 };
  const L = logs[op];
  Math[op] = two
    ? function (x, y) { const r = orig(x, y); const i = L.n++; L.a[i] = x; L.b[i] = y; L.r[i] = r; if (L.n === CHUNK && rs) flush(op); return r; }
    : function (x) { const r = orig(x); const i = L.n++; L.a[i] = x; L.r[i] = r; if (L.n === CHUNK && rs) flush(op); return r; };
}
for (const op of ONE) wrap(op, false);
for (const op of TWO) wrap(op, true);
// hypot: any number of arguments; two-argument calls batched, the rest checked one by one
{
  const orig = Math.hypot;
  logs.hypot2 = { a: new Float64Array(CHUNK), b: new Float64Array(CHUNK), r: new Float64Array(CHUNK), n: 0 };
  const L = logs.hypot2;
  Math.hypot = function (...xs) {
    const r = orig(...xs);
    if (xs.length === 2) { const i = L.n++; L.a[i] = +xs[0]; L.b[i] = +xs[1]; L.r[i] = r; if (L.n === CHUNK && rs) flush("hypot2"); }
    else if (hypotN.length < CHUNK) hypotN.push([xs.map(Number), r]);
    return r;
  };
}

const E = await import(join(HERE, ".engine.mjs"));
rs = E.engineRs();
const { loadCity, appWhere } = await import(join(HERE, "city.mjs"));
const city = loadCity(0, E.normalizeParcels);
const { parcels, bbls, adjacency } = city;
let g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined, appWhere(city)), parcels, bbls);
const t0 = performance.now();
for (let m = 0; m < YEARS * 12; m++) {
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  if (m % 12 === 11) console.log(`year ${(m + 1) / 12}  ${((performance.now() - t0) / 1000).toFixed(0)} s`);
}
for (const op of Object.keys(logs)) flush(op);
let hbad = 0;
for (const [xs, r] of hypotN) { const got = rs.math_hypot(Float64Array.from(xs)); if (!Object.is(got, r) && !(Number.isNaN(got) && Number.isNaN(r))) { hbad++; if (diffs.length < 20) diffs.push(`hypot(${xs}) V8 ${r} Rust ${got}`); } }
counts.hypotN = hypotN.length;
const total = Object.values(counts).reduce((a, b) => a + b, 0);
console.log(Object.entries(counts).map(([k, v]) => `${k} ${v.toLocaleString("en-US")}`).join(" · "));
if (diffs.length || hbad) { console.log(`${diffs.length + hbad} differ:\n  ${diffs.slice(0, 20).join("\n  ")}`); process.exit(1); }
console.log(`every one of ${total.toLocaleString("en-US")} calls over ${YEARS} years: the Rust math gives V8's answer, bit for bit`);
