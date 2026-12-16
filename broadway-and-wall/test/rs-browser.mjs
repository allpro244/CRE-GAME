// THE BROWSER SHADOW REPORT (RUST_PORT_PLAN.md phase 5's gate): the month with Rust holding the state, against
// TypeScript alone, in a real Chromium (Playwright) and in Node, month by month from the same saved state
// (test/rs-browser-run.mjs). Lists every value that differs with its distance in ulps. Passes when Node is exact and
// the browser differs by no more than --max-ulps (4) anywhere: the engine's Rust carries V8's own math (fmath.rs), so
// a browser difference can only come from a Math function the page's V8 computes otherwise than Node's.
//
//   node tools/engine-rs.mjs --typed-state <node-dir>
//   node tools/engine-rs.mjs --typed-web <web-dir>
//   node test/rs-browser.mjs --typed <node-dir> --typed-web <web-dir> [--months 24] [--seeds 550991,12007]
//       [--max-ulps 4] [--no-node] [--no-browser] [--out report.json] [--math N] [--node-math]
//
// --node-math: the page's Math.exp, log, log10, log2, log1p, expm1, pow, sin, cos, atan, atan2, tanh, cbrt and hypot are
// replaced by the engine's own (fmath.rs, node's V8's) before the run. With them the browser must be exact: that
// proves the page's Math is the whole of the difference.
import { assertFreshBundle } from "./fresh.mjs";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

assertFreshBundle();
const HERE = dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const has = (k) => process.argv.includes(k);
const MONTHS = Number(arg("--months", 24));
const SEEDS = arg("--seeds", "550991,12007").split(",").map(Number);
const MAX_ULPS = Number(arg("--max-ulps", 4));
const TYPED = arg("--typed"), WEB = arg("--typed-web");
if ((!has("--no-node") && !TYPED) || (!has("--no-browser") && !WEB)) {
  console.error("rs-browser: --typed <dir> (engine-rs --typed-state) and --typed-web <dir> (engine-rs --typed-web)"); process.exit(2);
}

const E = await import("./.engine.mjs");
const { loadCity, appWhere } = await import("./city.mjs");
const { shadowRun, mathProbe } = await import("./rs-browser-run.mjs");
const c = loadCity(0, E.normalizeParcels);
const city = { parcels: c.parcels, bbls: c.bbls, adjacency: c.adjacency, where: appWhere(c) };
const opts = { seeds: SEEDS, months: MONTHS };
// the opening states, made once here and handed to every run: a new game is TypeScript on this JavaScript's Math, so
// each environment would otherwise open a different game and its Rust months could not be compared
city.starts = {};
for (const seed of SEEDS) { const p = JSON.parse(JSON.stringify(city.parcels)), b = [...city.bbls]; city.starts[seed] = JSON.stringify(E.firstListings(E.newGame(seed, p, 40_000_000, undefined, city.where), p, b), E.rsReplacer); }

/** One side's report, summarised: per month the count and the largest distance; every difference over the bar. */
function summarise(name, r) {
  const all = r.months.flatMap((x) => x.diffs.map((d) => ({ seed: x.seed, m: x.m, ...d })));
  const nonNum = all.filter((d) => d.ulps === null);
  const num = all.filter((d) => d.ulps !== null);
  const maxU = num.reduce((a, d) => Math.max(a, d.ulps), 0);
  const hist = {};
  for (const d of num) { const k = d.ulps <= 4 ? String(d.ulps) : d.ulps <= 1024 ? "5-1024" : "more"; hist[k] = (hist[k] ?? 0) + 1; }
  console.log(`== ${name}: ${r.months.length} months, ${all.length} differing value(s) (${num.length} numbers, ${nonNum.length} other), largest ${maxU} ulp${maxU === 1 ? "" : "s"}; TypeScript ${(r.ms.ts / 1000).toFixed(1)} s, held Rust ${(r.ms.rs / 1000).toFixed(1)} s`);
  if (num.length) console.log(`   by ulps: ${Object.entries(hist).map(([k, n]) => `${k}: ${n}`).join(", ")}`);
  for (const x of r.months) if (x.diffs.length) console.log(`   seed ${x.seed} month ${x.m}: ${x.diffs.length}, largest ${x.diffs.reduce((a, d) => Math.max(a, d.ulps ?? Infinity), 0)} ulps`);
  for (const d of all.slice(0, 40)) console.log(`   ${d.seed}/${d.m} ${d.path}: ${d.ts} (TypeScript) vs ${d.rs} (Rust)${d.ulps === null ? "" : `, ${d.ulps} ulp${d.ulps === 1 ? "" : "s"}`}`);
  if (all.length > 40) console.log(`   ... and ${all.length - 40} more`);
  return { all, nonNum, maxU };
}

/** The math probe's table: which functions differ from the engine's Rust (node's V8), on how many inputs, by how much. */
function mathTable(name, m) {
  const off = Object.entries(m).filter(([, x]) => x.differ);
  console.log(`== ${name}, Math against the engine's Rust (V8's fdlibm as node's V8 has it): ${off.length ? off.map(([k, x]) => `${k} ${x.differ}/${x.n} (up to ${x.maxUlps} ulp${x.maxUlps === 1 ? "" : "s"})`).join(", ") : "every function identical"}`);
  for (const [k, x] of off) console.log(`   ${k}(${x.worst.a}${x.worst.b !== undefined ? `, ${x.worst.b}` : ""}) = ${x.worst.js} here, ${x.worst.rs} in Rust`);
  return off.length;
}
const N_MATH = Number(arg("--math", 200000));
const result = {};
let bad = 0;
if (!has("--no-node")) {
  const rs = createRequire(import.meta.url)(`${TYPED}/engine_rs.js`);
  result.nodeMath = mathProbe(rs, N_MATH);
  if (mathTable("Node", result.nodeMath)) { bad++; console.error("FAIL  Node: its Math must be the engine's"); }
  const r = await shadowRun(E, rs, city, { ...opts, log: (s) => process.stdout.write(`\r   node: ${s}      `) });
  process.stdout.write("\n");
  result.nodeRun = r.months.map(({ seed, m, tsHash, rsHash }) => ({ seed, m, tsHash, rsHash }));
  const s = summarise("Node", r);
  result.node = { ...s, driven: r.driven, ms: r.ms };
  if (s.all.length) { bad++; console.error("FAIL  Node: the held Rust month must be exact in Node"); }
}
if (!has("--no-browser")) {
  // the page: the engine bundle, the shared run, the typed web build and the city, served from one origin
  const FILES = {
    "/engine.mjs": [join(HERE, ".engine.mjs"), "text/javascript"],
    "/run.mjs": [join(HERE, "rs-browser-run.mjs"), "text/javascript"],
    "/rs/engine_rs.js": [join(WEB, "engine_rs.js"), "text/javascript"],
    "/rs/engine_rs_bg.wasm": [join(WEB, "engine_rs_bg.wasm"), "application/wasm"],
  };
  for (const [, [f]] of Object.entries(FILES)) if (!existsSync(f)) { console.error(`rs-browser: missing ${f}`); process.exit(2); }
  const cityText = JSON.stringify(city);
  const server = createServer((req, res) => {
    const u = req.url.split("?")[0];
    if (u === "/") { res.writeHead(200, { "content-type": "text/html" }); res.end("<!doctype html><meta charset=utf-8><title>rs-browser</title>"); return; }
    if (u === "/city.json") { res.writeHead(200, { "content-type": "application/json" }); res.end(cityText); return; }
    const f = FILES[u];
    if (!f) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": f[1] }); res.end(readFileSync(f[0]));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const { chromium } = createRequire(import.meta.url)("playwright");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on("console", (m) => { const t = m.text(); if (t.startsWith("rs-browser:")) process.stdout.write(`\r   browser: ${t.slice(12)}      `); });
    await page.goto(base + "/");
    const ver = await browser.version();
    const { math, r } = await page.evaluate(async ({ opts, nMath, nodeMath }) => {
      const glue = await import("/rs/engine_rs.js");
      await glue.default({ module_or_path: await (await fetch("/rs/engine_rs_bg.wasm")).arrayBuffer() });
      const { shadowRun, mathProbe } = await import("/run.mjs");
      const math = mathProbe(glue, nMath);
      // before the engine loads: a module may keep a Math function it read at load
      if (nodeMath) {
        const one = new Float64Array(1), two = new Float64Array(1), none = new Float64Array(0);
        for (const op of ["exp", "log", "log10", "log2", "log1p", "expm1", "sin", "cos", "atan", "tanh", "cbrt"]) Math[op] = (x) => { one[0] = x; return glue.math_batch(op, one, none)[0]; };
        for (const op of ["pow", "atan2"]) Math[op] = (x, y) => { one[0] = x; two[0] = y; return glue.math_batch(op, one, two)[0]; };
        Math.hypot = (...xs) => glue.math_hypot(new Float64Array(xs.map(Number)));
      }
      const E = await import("/engine.mjs");
      const city = await (await fetch("/city.json")).json();
      return { math, r: opts.months > 0 ? await shadowRun(E, glue, city, { ...opts, log: (s) => console.log("rs-browser: " + s) }) : { months: [], driven: {}, ms: { ts: 0, rs: 0 } } };
    }, { opts, nMath: N_MATH, nodeMath: has("--node-math") });
    process.stdout.write("\n");
    result.browserMath = math;
    mathTable(`Chromium ${await browser.version()}`, math);
    process.stdout.write("\n");
    result.browserRun = r.months.map(({ seed, m, tsHash, rsHash }) => ({ seed, m, tsHash, rsHash }));
    const s = summarise(`Chromium ${ver}${has("--node-math") ? " with node's Math" : ""}`, r);
    result.browser = { version: ver, ...s, driven: r.driven, ms: r.ms };
    if (s.nonNum.length || s.maxU > MAX_ULPS) { bad++; console.error(`FAIL  Chromium: ${s.nonNum.length} non-numeric difference(s), largest ${s.maxU} ulps (bar ${MAX_ULPS})`); }
  } finally { await browser.close(); server.close(); }
}
// the same WebAssembly from the same state: the Rust month must be the same everywhere (by hash, month by month)
if (result.nodeRun && result.browserRun) {
  const nm = new Map(result.nodeRun.map((x) => [`${x.seed}/${x.m}`, x]));
  const off = result.browserRun.filter((x) => nm.get(`${x.seed}/${x.m}`)?.rsHash !== x.rsHash);
  const tsSame = result.browserRun.filter((x) => nm.get(`${x.seed}/${x.m}`)?.tsHash === x.tsHash).length;
  console.log(`== across environments: the held Rust month is ${off.length ? `DIFFERENT in ${off.length}` : "identical in every one"} of ${result.browserRun.length} months (Chromium against Node); TypeScript's month is identical in ${tsSame}`);
  if (off.length) { bad++; console.error("FAIL  the Rust month must not depend on the browser"); }
}
if (arg("--out")) writeFileSync(arg("--out"), JSON.stringify(result, null, 1));
console.log(bad ? `rs-browser: ${bad} side(s) over the bar` : `rs-browser: the held Rust month is exact in Node${has("--no-browser") ? "" : ` and within ${MAX_ULPS} ulps in Chromium`}`);
process.exit(bad ? 1 : 0);
