// THE RUST ENGINE'S MATH IS V8'S MATH, BIT FOR BIT (RUST_PORT_PLAN.md, phase 0 step 3).
//
//   pnpm engine:rs && pnpm engine && node test/rs-math.mjs [--n 1000000] [--args file]
//
// JavaScript leaves Math.pow/exp/log/... unspecified in the last bit; V8 uses
// its fdlibm port (and its own Math.hypot). engine-rs/src/fmath.rs carries
// those routines; this compares them with V8 here, in this process, on:
//  - random inputs: uniform over the ranges the engine uses, log-uniform over
//    every magnitude, and raw random bit patterns (every exponent, NaN, inf,
//    subnormals), plus the edge values;
//  - with --args, every argument a run actually fed them (tools/math-args.mjs
//    logs them from a long run).
// Exit 1 on any difference, naming the function, the input and both bit patterns.
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const rs = E.engineRs();
const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const N = Number(flag("n", 1_000_000)), ARGS = flag("args", "");

// a fixed-seed generator (mulberry32) so a failure is reproducible
let seed = 0x9e3779b9;
const u = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const bits = new DataView(new ArrayBuffer(8));
const rawDouble = () => { bits.setUint32(0, (u() * 4294967296) >>> 0); bits.setUint32(4, (u() * 4294967296) >>> 0); return bits.getFloat64(0); };
const logUniform = (lo, hi) => Math.exp(Math.log(lo) + (Math.log(hi) - Math.log(lo)) * u()) * (u() < 0.5 ? -1 : 1);
const hex = (x) => { bits.setFloat64(0, x); return bits.getBigUint64(0).toString(16).padStart(16, "0"); };
const EDGE = [0, -0, 1, -1, 2, -2, 0.5, -0.5, 3, 10, 1e-300, -1e-300, 5e-324, -5e-324, 2.2250738585072014e-308, 1e300, -1e300,
  Infinity, -Infinity, NaN, Math.PI, Math.PI / 2, Math.PI / 4, 709.782712893384, -745.1332191019411, 0.6931471805599453, 1 / 3,
  Number.MAX_VALUE, -Number.MAX_VALUE, 0.9999999999999999, 1.0000000000000002, 1e-8, -1e-8, 22, 56 * Math.LN2, 2 ** 31, 2 ** 53, 2 ** 64];

const JS = {
  pow: Math.pow, exp: Math.exp, log: Math.log, hypot: (x, y) => Math.hypot(x, y), cbrt: Math.cbrt, log1p: Math.log1p,
  expm1: Math.expm1, cos: Math.cos, sin: Math.sin, atan2: Math.atan2, atan: Math.atan, tanh: Math.tanh, log2: Math.log2, log10: Math.log10,
};
const TWO = new Set(["pow", "hypot", "atan2"]);
// where the engine's own arguments live, for each function
const near = {
  pow: () => [u() < 0.5 ? u() * 4 : logUniform(1e-6, 1e6) , u() < 0.3 ? Math.round(u() * 40 - 10) : (u() < 0.5 ? u() * 4 - 2 : logUniform(1e-6, 1e3))],
  exp: () => [u() * 60 - 30], log: () => [logUniform(1e-12, 1e15)], hypot: () => [u() * 4e4 - 2e4, u() * 4e4 - 2e4],
  cbrt: () => [logUniform(1e-9, 1e12)], log1p: () => [u() * 4 - 0.999], expm1: () => [u() * 8 - 4],
  cos: () => [u() * 200 - 100], sin: () => [u() * 200 - 100], atan2: () => [u() * 2e3 - 1e3, u() * 2e3 - 1e3], atan: () => [u() * 20 - 10],
  tanh: () => [u() * 10 - 5], log2: () => [logUniform(1e-12, 1e15)], log10: () => [logUniform(1e-12, 1e15)],
};

let fails = 0;
function check(op, a, b, label) {
  const got = rs.math_batch(op, a, b ?? new Float64Array(0));
  let bad = 0;
  for (let i = 0; i < a.length; i++) {
    const want = TWO.has(op) ? JS[op](a[i], b[i]) : JS[op](a[i]);
    if (!Object.is(want, got[i]) && !(Number.isNaN(want) && Number.isNaN(got[i]))) {
      if (bad < 5) console.log(`  DIFF ${op}(${a[i]}${TWO.has(op) ? ", " + b[i] : ""}) V8 ${want} (${hex(want)}) Rust ${got[i]} (${hex(got[i])})`);
      bad++;
    }
  }
  console.log(`${bad ? "FAIL" : "ok  "}  ${op.padEnd(6)} ${label.padEnd(10)} ${a.length.toLocaleString("en-US")} inputs${bad ? `, ${bad} differ` : ""}`);
  if (bad) fails++;
}

for (const op of Object.keys(JS)) {
  const two = TWO.has(op);
  // edges, every pair of them for the two-argument functions
  {
    const a = [], b = [];
    for (const x of EDGE) { if (two) for (const y of EDGE) { a.push(x); b.push(y); } else { a.push(x); b.push(0); } }
    check(op, Float64Array.from(a), Float64Array.from(b), "edges");
  }
  for (const [label, gen] of [["near", near[op]], ["magnitude", () => [logUniform(1e-300, 1e300), logUniform(1e-300, 1e300)]], ["raw bits", () => [rawDouble(), rawDouble()]]]) {
    const a = new Float64Array(N), b = new Float64Array(N);
    for (let i = 0; i < N; i++) { const [x, y] = gen(); a[i] = x; b[i] = two ? y : 0; }
    check(op, a, b, label);
  }
}
// hypot over three and more arguments, as the engine calls it
{
  let bad = 0;
  for (let i = 0; i < 100000; i++) {
    const args = Array.from({ length: 1 + (i % 5) }, () => (u() < 0.9 ? u() * 2e4 - 1e4 : rawDouble()));
    const want = Math.hypot(...args), got = rs.math_hypot(Float64Array.from(args));
    if (!Object.is(want, got) && !(Number.isNaN(want) && Number.isNaN(got))) { if (bad++ < 5) console.log(`  DIFF hypot(${args}) V8 ${want} Rust ${got}`); }
  }
  console.log(`${bad ? "FAIL" : "ok  "}  hypot  1-5 args   100,000 calls${bad ? `, ${bad} differ` : ""}`);
  if (bad) fails++;
}
// every argument a run fed them
if (ARGS) {
  if (!existsSync(ARGS)) { console.log(`no ${ARGS}: run tools/math-args.mjs first`); process.exit(1); }
  const logged = JSON.parse(readFileSync(ARGS, "utf8"));
  for (const [op, cols] of Object.entries(logged)) {
    if (!JS[op]) continue;
    check(op, Float64Array.from(cols.a), Float64Array.from(cols.b ?? cols.a.map(() => 0)), "logged");
  }
}
if (fails) { console.log(`${fails} FAIL: the Rust math differs from V8's`); process.exit(1); }
console.log("the Rust math is V8's, bit for bit, on every input tried");
