// THE GAME STATE THROUGH RUST AND BACK, BYTE FOR BYTE (RUST_PORT_PLAN.md phase 2).
//
// Writes the state as a save writes it (JSON, typed columns as base64,
// save.ts exportSaveText), reads it into Rust's value tree
// (engine-rs/src/jsvalue.rs) and writes it back, and fails unless the text is
// the same to the byte: key order, number text, string escapes.
//
//   node test/rs-state.mjs                    default map: new game and --months months
//   BW_SIZE=giant node test/rs-state.mjs --save <file>
//   ... --dump <dir>                          also write each text for the native build:
//                                             (cd engine-rs && cargo run --release --bin json-check -- <dir>)
//
// --typed <dir>: THE TYPED STATE (phase 2). The state as the engine holds it
// (not packed; typed columns as base64) is read into the Rust types generated
// from types.ts (engine-rs/src/state, tools/rs-types.mjs) and back, and every
// value must come back. <dir> is the build with the typed state
// (node tools/engine-rs.mjs --typed-state <dir>); --dump writes the same texts
// for the native build (cargo run --release --features typed-state --bin state-check -- <dir>).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { deserialize } from "node:v8";
import { assertFreshBundle } from "./fresh.mjs";

assertFreshBundle();
const E = await import("./.engine.mjs");
const { loadCity, appWhere } = await import("./city.mjs");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const MONTHS = Number(arg("--months", 2));
const DUMP = arg("--dump");
const TYPED = arg("--typed");
const typed = TYPED ? (await import("node:module")).createRequire(import.meta.url)(`${TYPED}/engine_rs.js`) : null;
if (DUMP) mkdirSync(DUMP, { recursive: true });

function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
const replacer = (_k, val) => ArrayBuffer.isView(val) && !(val instanceof DataView)
  ? { __ta: val.constructor.name, b64: b64(new Uint8Array(val.buffer, val.byteOffset, val.byteLength)) } : val;

let n = 0;
function checkTyped(label, state) {
  const text = JSON.stringify(state, replacer);
  const t0 = performance.now();
  const got = typed.state_check(text);
  const ms = performance.now() - t0;
  if (got !== "ok") { console.error(`FAIL  ${label}: ${got}`); process.exit(1); }
  if (DUMP) writeFileSync(`${DUMP}/${String(n).padStart(3, "0")}.json`, text);
  n++;
  console.log(`ok    ${label.padEnd(24)} ${(text.length / 1e6).toFixed(1).padStart(6)} MB typed in Rust and back, every value (${ms.toFixed(0)} ms)`);
}
function check(label, state) {
  if (typed) return checkTyped(label, state);
  const text = JSON.stringify(E.packSaveState(state), replacer);
  const t0 = performance.now();
  const back = E.engineRs().json_roundtrip(text);
  const ms = performance.now() - t0;
  if (back !== text) {
    let i = 0; while (i < text.length && text[i] === back[i]) i++;
    console.error(`FAIL  ${label}: differs at character ${i} of ${text.length}`);
    console.error(`      JavaScript …${text.slice(Math.max(0, i - 60), i + 60)}`);
    console.error(`      Rust       …${back.slice(Math.max(0, i - 60), i + 60)}`);
    process.exit(1);
  }
  if (DUMP) writeFileSync(`${DUMP}/${String(n).padStart(3, "0")}.json`, text);
  n++;
  console.log(`ok    ${label.padEnd(24)} ${(text.length / 1e6).toFixed(1).padStart(6)} MB identical through Rust (${ms.toFixed(0)} ms)`);
}

const city = loadCity(0, E.normalizeParcels);
const { parcels, bbls, adjacency } = city;
const save = arg("--save");
let g = save ? deserialize(readFileSync(save)) : E.firstListings(E.newGame(550991, parcels, undefined, undefined, appWhere(city)), parcels, bbls);
check(`${save ? "save" : "new game"}, month ${g.month}`, g);
for (let m = 0; m < MONTHS; m++) { g = E.advanceMonth(g, parcels, bbls, adjacency); check(`month ${g.month}`, g); }
console.log(typed ? `the typed state in Rust holds every value of the game state (${n} states)` : `the game state goes through Rust and back byte for byte (${n} states)`);
