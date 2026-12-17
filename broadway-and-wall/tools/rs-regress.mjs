// RUST'S OWN REGRESSION GAMES (TS_RETIRE_PLAN.md step 4).
//
// Saved states of pnpm conserve's game (its town, its bot buying, borrowing and selling), each with the month the
// Rust engine plays from it, checked in under engine-rs/regress/. `cargo test --release --features typed-state
// --test regress` (engine-rs/tests/regress.rs) plays each saved month natively and must end on the same text,
// byte for byte (an FNV-1a 64 of it, and the month and cash for a person to read). No TypeScript is needed to run it.
//
// A snapshot is written only while TypeScript and Rust agree: here, the same month is played by TypeScript
// (advanceMonth) and by Rust (the WebAssembly build of the same lib, month_run_held as the desktop app calls it), and
// a snapshot whose two months differ in any value is refused.
//
//   node tools/engine-rs.mjs --typed-state <dir>
//   node tools/rs-regress.mjs --typed <dir> [--seed 550991] [--at 0,12,60,120]
//
// Rewriting the snapshots is a decision, like pnpm baseline: say why in the commit.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TYPED = arg("--typed");
if (!TYPED) { console.error("rs-regress: --typed <dir> (node tools/engine-rs.mjs --typed-state <dir>)"); process.exit(2); }
const SEED = Number(arg("--seed", 550991));
const AT = arg("--at", "0,12,60,120").split(",").map(Number).sort((a, b) => a - b);
const OUT = join(ROOT, "engine-rs", "regress");

const { assertFreshBundle } = await import(pathToFileURL(join(ROOT, "test", "fresh.mjs")).href);
assertFreshBundle();
const E = await import(pathToFileURL(join(ROOT, "test", ".engine.mjs")).href);
const { loadCity } = await import(pathToFileURL(join(ROOT, "test", "city.mjs")).href);
const { makeConserveBot } = await import(pathToFileURL(join(ROOT, "test", "conserve-bot.mjs")).href);
const rs = createRequire(import.meta.url)(join(TYPED, "engine_rs.js"));

// the state's text as the page sends it to the engine (src/engine/rsDrive.ts rsReplacer: a typed array as base64)
const replacer = (_k, v) => ArrayBuffer.isView(v) && !(v instanceof DataView)
  ? { __ta: v.constructor.name, b64: Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString("base64") } : v;
// one value, whichever engine wrote it: keys sorted, -0 as 0, a hole (undefined) as null, as a save writes them
const canon = (x) => typeof x === "number" ? (Object.is(x, -0) ? 0 : x)
  : !x || typeof x !== "object" ? x ?? null
  : Array.isArray(x) ? x.map(canon) : Object.fromEntries(Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => [k, canon(x[k])]));
/** FNV-1a 64 of the text's UTF-8 bytes (engine-rs/tests/regress.rs computes the same). */
const fnv = (text) => {
  let h = 0xcbf29ce484222325n;
  for (const b of Buffer.from(text, "utf8")) { h ^= BigInt(b); h = (h * 0x100000001b3n) & 0xffffffffffffffffn; }
  return h.toString(16).padStart(16, "0");
};
const ok = (r, what) => { if (String(r).startsWith("error")) { console.error(`rs-regress: ${what}: ${String(r).slice(0, 300)}`); process.exit(1); } return r; };

const { parcels: P0, adjacency } = loadCity(0, E.normalizeParcels);
const parcels = JSON.parse(JSON.stringify(P0));
const bbls = Object.keys(parcels);
let g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined), parcels, bbls);
const bot = makeConserveBot(E, { seed: SEED, START: g.cash });
mkdirSync(OUT, { recursive: true });
const adjText = JSON.stringify(adjacency ?? null);
writeFileSync(join(OUT, "town0.adjacency.json.gz"), gzipSync(adjText, { level: 9 }));
const expectedPath = join(OUT, "expected.json");
const expected = existsSync(expectedPath) ? JSON.parse(readFileSync(expectedPath, "utf8")) : {};

let m = 0, bad = 0;
for (const at of AT) {
  for (; m < at; m++) { g = E.advanceQuarter(g, parcels, bbls, adjacency); g = bot.step(g, parcels, m); }
  const name = `conserve-${SEED}-m${String(at).padStart(3, "0")}`;
  const stateText = JSON.stringify(g, replacer), parcelsText = JSON.stringify(parcels);
  // Rust: the month as the desktop app plays it (src/engine/nativeMonth.ts)
  ok(rs.parcels_load(parcelsText), "parcels_load"); ok(rs.adjacency_load(adjText), "adjacency_load");
  const held = rs.state_hold(stateText); if (held) ok(`error ${held}`, "state_hold");
  const run = JSON.parse(ok(rs.month_run_held(JSON.stringify({ prologue: true }), 0), "month_run_held"));
  if (run.at !== null) ok(`error: the runner stops at entry ${run.at}`, "month_run_held");
  const out = ok(rs.state_held(), "state_held");
  // TypeScript: the same month, on its own copies
  const pc = JSON.parse(parcelsText);
  const ts = E.advanceQuarter(structuredClone(g), pc, Object.keys(pc), adjacency);
  const a = JSON.stringify(canon(JSON.parse(JSON.stringify(ts, replacer)))), b = JSON.stringify(canon(JSON.parse(out)));
  const sha = (t) => createHash("sha1").update(t).digest("hex").slice(0, 12);
  if (a !== b) { bad++; console.error(`REFUSED ${name}: TypeScript ${sha(a)} and Rust ${sha(b)} differ; no snapshot`); continue; }
  writeFileSync(join(OUT, `${name}.state.json.gz`), gzipSync(stateText, { level: 9 }));
  // the parcel table, one file a distinct table (a lot split changes it)
  const parcelsFile = `town0.parcels-${fnv(parcelsText).slice(0, 8)}.json.gz`;
  if (!existsSync(join(OUT, parcelsFile))) writeFileSync(join(OUT, parcelsFile), gzipSync(parcelsText, { level: 9 }));
  const o = JSON.parse(out);
  expected[name] = { parcels: parcelsFile, adjacency: "town0.adjacency.json.gz", fnv: fnv(out), month: o.month, cash: o.cash };
  console.log(`${name}: month ${o.month}, cash ${Math.round(o.cash)}, fnv ${expected[name].fnv} (TypeScript and Rust agree)`);
}
writeFileSync(expectedPath, JSON.stringify(Object.fromEntries(Object.entries(expected).sort()), null, 1) + "\n");
if (bad) process.exit(1);
