// THE MONTH IN THE SIM WORKER IS THE MONTH ON THE PAGE.
//
//   node test/worker-determinism.mjs          (MONTHS=24 SEED=550991 by default)
//
// The browser closes each month in a Web Worker (src/state/simWorker.ts): the
// town goes over once, then each month the page posts the state it holds and
// takes back the state the worker returns, with the register buffers
// transferred rather than copied. That is only allowed if it changes nothing,
// so this runs the REAL worker module under Node's worker_threads, the same
// way, and checks every month against the same months closed on one thread:
// the JSON of the state, hashed, byte for byte. Then a Year span (cap 12) the
// same way, which is what the 1 yr button sends.
//
// One bundle serves both sides, built here from src/ (not test/.engine.mjs),
// so the two runs are the same engine code by construction.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MessageChannel, Worker } from "node:worker_threads";
import { build } from "esbuild";

const HERE = dirname(fileURLToPath(import.meta.url));
const ENTRY = join(HERE, ".entry-simworker.ts");
const OUT = join(HERE, ".engine-simworker.mjs");
const MONTHS = Number(process.env.MONTHS ?? 24);
const SEED = Number(process.env.SEED ?? 550991);

writeFileSync(ENTRY, [
  `export * from "../src/state/simWorker";`,
  `export { advanceMonth, advanceUntilAttention, newGame, firstListings } from "../src/engine/sim";`,
  `export { normalizeParcels } from "../src/engine/mix";`,
].join("\n"));
// simWorker.ts talks to `self`, as a browser worker does. Under worker_threads
// `self` is the parent port; on the main thread it is a stub nobody calls.
const banner = `import { parentPort as __pp, isMainThread as __main } from "node:worker_threads";
globalThis.self = __main ? {} : { postMessage: (m, t) => __pp.postMessage(m, t), set onmessage(f) { __pp.on("message", (data) => f({ data })); } };`;
await build({
  entryPoints: [ENTRY], bundle: true, format: "esm", platform: "node", outfile: OUT,
  tsconfig: join(HERE, "..", "tsconfig.json"), banner: { js: banner }, logLevel: "warning",
});

const E = await import(OUT);
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);

/** The state as JSON, typed-array columns as their exact bytes, hashed. */
const hash = (s) => createHash("sha256").update(JSON.stringify(s, (_k, v) =>
  ArrayBuffer.isView(v) ? { [v.constructor.name]: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64") } : v,
)).digest("hex");

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fails++; };

const g0 = E.firstListings(E.newGame(SEED, parcels), parcels, bbls);
const g0Hash = hash(g0);
// --- the worker, driven the way state/simClient.ts drives it -----------------
const w = new Worker(OUT);
const waiting = new Map();
w.on("message", (r) => { const p = waiting.get(r.id); waiting.delete(r.id); p(r); });
w.on("error", (e) => { console.error("worker error:", e); process.exit(1); });
let seq = 0;
const ask = (msg) => new Promise((res) => { const id = ++seq; waiting.set(id, res); w.postMessage({ ...msg, id }); });
w.postMessage({ type: "town", town: { id: 1, parcels, bbls, adjacency } });

const viaWorker = [];
let tWorker = 0;
{
  let s = g0;
  for (let m = 0; m < MONTHS; m++) {
    const t = performance.now();
    const r = await ask({ type: "month", town: 1, s });
    tWorker += performance.now() - t;
    if (r.err) { console.error(r.err); process.exit(1); }
    s = r.s;
    viaWorker.push(hash(s));
  }
}
const spanW = await ask({ type: "span", town: 1, s: g0, cap: 12, seen: [] });

// --- CLOSED AHEAD (state/simClient.ts): two workers, months alternating, and a
// guess thrown away between them. Every even month is closed by a second
// worker from the state the first returned; before each odd month the second
// worker also closes a month from a DIFFERENT state (one dollar more cash —
// the player acted) whose result is dropped, as the page drops a stale guess.
// The months that are kept must be the months one thread closes.
const w2 = new Worker(OUT);
const waiting2 = new Map();
w2.on("message", (r) => { const p = waiting2.get(r.id); waiting2.delete(r.id); p(r); });
w2.on("error", (e) => { console.error("worker 2 error:", e); process.exit(1); });
const ask2 = (msg) => new Promise((res) => { const id = ++seq; waiting2.set(id, res); w2.postMessage({ ...msg, id }); });
w2.postMessage({ type: "town", town: { id: 1, parcels, bbls, adjacency } });
const viaAhead = [];
{
  let s = g0;
  for (let m = 0; m < MONTHS; m++) {
    if (m % 2 === 1) {
      const stale = { ...s, cash: s.cash + 1 };
      const dropped = await ask2({ type: "month", town: 1, s: stale });
      if (dropped.err) { console.error(dropped.err); process.exit(1); }
    }
    const r = await (m % 2 === 0 ? ask2 : ask)({ type: "month", town: 1, s });
    if (r.err) { console.error(r.err); process.exit(1); }
    s = r.s;
    viaAhead.push(hash(s));
  }
}
// --- WITH HELPERS (option 2 step 1): a month worker handed ports to two
// helper workers, wired as state/simClient.ts wires them; the helpers price
// the town's lots as each firms' turn opens. The months must be the same.
const w3 = new Worker(OUT);
const helpersW = [new Worker(OUT), new Worker(OUT)];
const waiting3 = new Map();
w3.on("message", (r) => { const p = waiting3.get(r.id); waiting3.delete(r.id); p(r); });
for (const x of [w3, ...helpersW]) x.on("error", (e) => { console.error("helper-lane worker error:", e); process.exit(1); });
const ask3 = (msg) => new Promise((res) => { const id = ++seq; waiting3.set(id, res); w3.postMessage({ ...msg, id }); });
{
  const ports = helpersW.map((h) => { const ch = new MessageChannel(); h.postMessage({ type: "helper", port: ch.port1 }, [ch.port1]); return ch.port2; });
  w3.postMessage({ type: "helpers", ports }, ports);
}
w3.postMessage({ type: "town", town: { id: 1, parcels, bbls, adjacency } });
const viaHelpers = [];
{
  let s = g0;
  for (let m = 0; m < MONTHS; m++) {
    const r = await ask3({ type: "month", town: 1, s });
    if (r.err) { console.error(r.err); process.exit(1); }
    s = r.s;
    viaHelpers.push(hash(s));
  }
}
const spanH = await ask3({ type: "span", town: 1, s: g0, cap: 12, seen: [] });
for (const x of [w3, ...helpersW]) await x.terminate();
await w2.terminate();
await w.terminate();
ok(hash(g0) === g0Hash, "posting the state to the worker leaves the page's copy untouched");

// --- the same months on one thread -------------------------------------------
const onPage = [];
let tPage = 0;
{
  let s = structuredClone(g0);
  for (let m = 0; m < MONTHS; m++) {
    const t = performance.now();
    s = E.advanceMonth(s, parcels, bbls, adjacency);
    tPage += performance.now() - t;
    onPage.push(hash(s));
  }
  // the check can fail: one household's weight moved is a different hash
  const probe = structuredClone(s);
  probe.households.a.wt[0] += 1;
  ok(hash(probe) !== onPage.at(-1), "the hash sees one register value move (the check can fail)");
}
const spanP = E.advanceUntilAttention(structuredClone(g0), parcels, bbls, adjacency, 12, []);

const firstOff = onPage.findIndex((h, i) => h !== viaWorker[i]);
ok(firstOff < 0, firstOff < 0
  ? `${MONTHS} months, worker vs one thread: every month byte-identical (final ${onPage.at(-1).slice(0, 16)})`
  : `${MONTHS} months, worker vs one thread: first differs at month ${firstOff + 1}`);
const firstOffAhead = onPage.findIndex((h, i) => h !== viaAhead[i]);
ok(firstOffAhead < 0, firstOffAhead < 0
  ? `${MONTHS} months closed across two workers with a dropped guess between them: every month byte-identical to one thread`
  : `${MONTHS} months across two workers with a dropped guess: first differs at month ${firstOffAhead + 1}`);
// against the plain worker: both start cold (a fresh module), as the game's
// workers do; one thread here runs warm after newGame, and on main that alone
// differs (a memo from the opening served in month 1, filed 2026-12-12)
const firstOffHelp = viaWorker.findIndex((h, i) => h !== viaHelpers[i]);
ok(firstOffHelp < 0, firstOffHelp < 0
  ? `${MONTHS} months closed with two helper workers pricing land: every month byte-identical to the plain worker`
  : `${MONTHS} months with helpers: first differs from the plain worker at month ${firstOffHelp + 1}`);
ok(spanH.span && spanW.span && hash(spanH.span.s) === hash(spanW.span.s) && spanH.span.months === spanW.span.months && spanH.span.reason === spanW.span.reason,
  `a Year span with helpers: the plain worker's state, ${spanW.span?.months} months`);
ok(spanW.span && hash(spanW.span.s) === hash(spanP.s) && spanW.span.months === spanP.months && spanW.span.reason === spanP.reason,
  `a Year span (cap 12), worker vs one thread: same state, ${spanP.months} months, stop "${spanP.reason ?? "none"}"`);
console.log(`      seed ${SEED}, ${bbls.length} lots · ${(tPage / MONTHS).toFixed(0)} ms/month on one thread, ${(tWorker / MONTHS).toFixed(0)} ms/month round trip through the worker`);
process.exit(fails ? 1 : 0);
