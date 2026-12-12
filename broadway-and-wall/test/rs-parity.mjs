// THE RUST ENGINE AGAINST THE TYPESCRIPT ENGINE, VALUE FOR VALUE (RUST_PORT_PLAN.md, phase 0 step 6).
//
//   pnpm engine:rs && pnpm engine && node test/rs-parity.mjs [suite ...] [--n 200000]
//
// Runs a piece of the engine both ways on the same inputs and reports the
// first difference, field by field (`firstDifference`, exported for the
// harnesses that compare larger things: a land price per lot, later a month).
// Suites (all by default):
//   rng    mulberry32 and the named channels (market.ts), draw for draw
//   keys   JavaScript's object key order (engine-rs JsMap) under random sets and deletes
//   fmt    String(x), x.toFixed(d), x.toLocaleString() on random and edge numbers
//   math   V8's Math functions (the full proof is test/rs-math.mjs and tools/math-args.mjs)
// Exit 1 on any difference.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The first place two values differ, as a path and both sides, or null.
 * Numbers compare with Object.is (so -0 and 0 differ, NaN equals NaN);
 * objects by their keys in JavaScript's order, then each value; typed arrays
 * element by element.
 */
export function firstDifference(a, b, path = "") {
  if (Object.is(a, b)) return null;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") {
    return { path: path || "(value)", a, b };
  }
  if (ArrayBuffer.isView(a) || Array.isArray(a)) {
    if (a.constructor !== b.constructor) return { path: path + " (type)", a: a.constructor.name, b: b.constructor.name };
    if (a.length !== b.length) return { path: path + ".length", a: a.length, b: b.length };
    for (let i = 0; i < a.length; i++) { const d = firstDifference(a[i], b[i], `${path}[${i}]`); if (d) return d; }
    return null;
  }
  const ka = Object.keys(a), kb = Object.keys(b);
  for (let i = 0; i < Math.max(ka.length, kb.length); i++) {
    if (ka[i] !== kb[i]) return { path: `${path} (key #${i})`, a: ka[i], b: kb[i] };
    const d = firstDifference(a[ka[i]], b[kb[i]], `${path}.${ka[i]}`);
    if (d) return d;
  }
  return null;
}
export const showDifference = (d) => `${d.path}: TypeScript ${fmtV(d.a)}, Rust ${fmtV(d.b)}`;
const fmtV = (v) => (typeof v === "number" ? `${v}${Object.is(v, -0) ? " (-0)" : ""}` : JSON.stringify(v));

const HERE = dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const E = await import(join(HERE, ".engine.mjs"));
  const rs = E.engineRs();
  const argv = process.argv.slice(2);
  const flag = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
  const N = Number(flag("n", 200_000));
  const wanted = argv.filter((a, i) => !a.startsWith("--") && !(i > 0 && argv[i - 1].startsWith("--")));
  const suites = wanted.length ? wanted : ["rng", "keys", "fmt", "math"];

  let seed = 0x2545f491;
  const u = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (xs) => xs[Math.floor(u() * xs.length)];
  const bits = new DataView(new ArrayBuffer(8));
  const rawDouble = () => { bits.setUint32(0, (u() * 4294967296) >>> 0); bits.setUint32(4, (u() * 4294967296) >>> 0); return bits.getFloat64(0); };
  let fails = 0;
  const report = (name, d, n) => {
    console.log(`${d ? "FAIL" : "ok  "}  ${name.padEnd(34)} ${n.toLocaleString("en-US")} compared${d ? `\n      first difference at ${showDifference(d)}` : ""}`);
    if (d) fails++;
  };

  for (const suite of suites) {
    if (suite === "rng") {
      // one stream: draws and states from many seeds, including uint32 and negative states
      {
        let d = null, n = 0;
        for (let k = 0; k < 2000 && !d; k++) {
          const s0 = k < 1000 ? Math.floor(u() * 4294967296) : (Math.floor(u() * 4294967296) | 0);
          const want = [];
          let st = s0;
          for (let i = 0; i < 100; i++) { const r = E.mulberry32Step(st); st = r.state; want.push(r.value); }
          d = firstDifference(want, Array.from(rs.rng_draws(s0, 100)), `seed ${s0} draw`);
          n += 100;
        }
        report("rng: mulberry32 draws", d, n);
      }
      // channel seeds
      {
        let d = null, n = 0;
        const chans = [...E.RNG_CHANNELS, "exit", "land", "nation", "capital", "homes", "growth", "é", ""];
        for (let k = 0; k < 2000 && !d; k++) {
          const sd = k % 3 ? Math.floor(u() * 4294967296) : rawDouble();
          for (const ch of chans) { n++; const dd = firstDifference(E.channelSeed(sd, ch), rs.rng_channel_seed(sd, ch), `channelSeed(${sd}, ${ch})`); if (dd) { d = dd; break; } }
        }
        report("rng: channelSeed", d, n);
      }
      // a game's streams: random channels drawn in random order, new games and legacy single-stream saves
      {
        let d = null, n = 0;
        const chans = [...E.RNG_CHANNELS, "exit", "land", "nation", "capital", "homes", "growth"];
        for (let k = 0; k < 400 && !d; k++) {
          const sd = k === 0 ? 0 : Math.floor(u() * 4294967296);
          const legacy = k % 5 === 4;
          const s = { rng: sd || 1, seed: sd, streams: legacy ? undefined : E.initStreams(sd) };
          const seq = Array.from({ length: 300 }, () => pick(chans));
          const draws = seq.map((ch) => E.rng(s, ch));
          const lines = draws.map((x) => String(x)).join("\n") + "\n\n" + (s.streams ? Object.entries(s.streams).map(([kk, v]) => `${kk}=${v}\n`).join("") : "") + `rng=${s.rng}`;
          const got = rs.rng_replay(sd, legacy, seq.join("\n"));
          const la = lines.split("\n"), lb = got.split("\n");
          d = firstDifference(la, lb, `seed ${sd}${legacy ? " (legacy)" : ""} line`);
          n += seq.length;
        }
        report("rng: named channels (rng(s, ch))", d, n);
      }
    }
    if (suite === "keys") {
      let d = null, n = 0;
      const pool = () => {
        const r = u();
        if (r < 0.35) return String(1000000000 + Math.floor(u() * 4000000000)); // bbls (indexes when < 2^32-1)
        if (r < 0.45) return String(Math.floor(u() * 100));
        if (r < 0.5) return pick(["4294967294", "4294967295", "4294967296", "0", "00", "01", "-0", "-1", "1.5", "1e3", " 1", "", "NaN"]);
        if (r < 0.8) return pick(["office", "retail", "multifamily", "industrial", "econ", "rivals", "a", "b", "z"]) + (u() < 0.5 ? "" : String(Math.floor(u() * 20)));
        return "r" + Math.floor(u() * 50);
      };
      for (let k = 0; k < 500 && !d; k++) {
        const o = {};
        const ops = [];
        let i = 0;
        const keys = Array.from({ length: 20 + Math.floor(u() * 60) }, pool);
        for (let j = 0; j < 400; j++) {
          const key = pick(keys);
          if (u() < 0.7) { ops.push("set " + key); o[key] = i++; } else { ops.push("del " + key); delete o[key]; }
        }
        const want = Object.entries(o).map(([kk, v]) => `${kk}:${v}`);
        const fin = []; for (const kk in o) fin.push(kk);
        const got = rs.keys_replay(ops.join("\n"));
        d = firstDifference(want, got === "" ? [] : got.split("\n"), `object #${k} entry`) ?? firstDifference(fin, Object.keys(o), `object #${k} for…in`);
        n += ops.length;
      }
      report("keys: Object.entries / for…in order", d, n);
    }
    if (suite === "fmt") {
      const EDGE = [0, -0, 1, -1, 0.5, -0.5, 1.5, 2.5, 1.005, 1.0005, 0.9995, 0.1 + 0.2, 1e21, -1e21, 1e20, 999999999999999999999, 1e-7, 1e-6, 5e-324, 1.7976931348623157e308,
        NaN, Infinity, -Infinity, 123456789.123456789, 0.000001234, 4.35, 4.345, 1.45, 8.575, 1234.5678, -1234.5678, 2 ** 53, 2 ** 53 + 2, 0.045, 0.0045];
      const gens = [
        ["edges", () => pick(EDGE)],
        ["money", () => (u() < 0.5 ? -1 : 1) * Math.round(u() * 1e9) / 100],
        ["ratios", () => (u() - 0.5) * 20],
        ["magnitudes", () => (u() < 0.5 ? -1 : 1) * Math.exp((u() - 0.5) * 120)],
        ["raw bits", rawDouble],
      ];
      for (const [label, gen] of gens) {
        const xs = Float64Array.from({ length: label === "edges" ? EDGE.length : N }, (_, i) => (label === "edges" ? EDGE[i] : gen()));
        const arr = Array.from(xs);
        const cmp = (name, want, got) => report(`fmt: ${name} ${label}`, firstDifference(want, got.split("\n"), `x`), want.length);
        cmp("String(x)", arr.map((x) => String(x)), rs.fmt_batch("string", xs, 0));
        for (const dgt of [0, 1, 2, 3, 4, 5, 6, 20]) cmp(`toFixed(${dgt})`, arr.map((x) => x.toFixed(dgt)), rs.fmt_batch("fixed", xs, dgt));
        for (const dgt of [1, 2, 3, 5, 8, 12, 17, 21, 30]) cmp(`toPrecision(${dgt})`, arr.map((x) => x.toPrecision(dgt)), rs.fmt_batch("precision", xs, dgt));
        cmp("toLocaleString()", arr.map((x) => x.toLocaleString()), rs.fmt_batch("locale", xs, 0));
        cmp('toLocaleString("en-US")', arr.map((x) => x.toLocaleString("en-US")), rs.fmt_batch("locale", xs, 0));
      }
    }
    if (suite === "math") {
      const ops = { pow: Math.pow, exp: Math.exp, log: Math.log, cbrt: Math.cbrt, log1p: Math.log1p, expm1: Math.expm1, cos: Math.cos, atan2: Math.atan2, hypot: (a, b) => Math.hypot(a, b), tanh: Math.tanh, log2: Math.log2, log10: Math.log10 };
      for (const [op, f] of Object.entries(ops)) {
        const a = Float64Array.from({ length: N }, () => (u() < 0.5 ? rawDouble() : (u() - 0.3) * 50));
        const b = Float64Array.from({ length: N }, () => (u() < 0.5 ? rawDouble() : (u() - 0.3) * 8));
        const two = f.length === 2 || op === "hypot";
        const want = Array.from(a, (x, i) => (two ? f(x, b[i]) : f(x)));
        report(`math: ${op}`, firstDifference(want, Array.from(rs.math_batch(op, a, two ? b : new Float64Array(0))), `${op} input`), N);
      }
    }
  }
  if (fails) { console.log(`${fails} FAIL`); process.exit(1); }
  console.log(`the Rust engine matches the TypeScript on every suite run (${suites.join(", ")})`);
}
